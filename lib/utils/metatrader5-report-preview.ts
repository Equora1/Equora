import { CSV_IMPORT_LIMITS } from "@/lib/utils/trade-import";

const fields = ["time", "deal", "symbol", "type", "direction", "volume", "price", "order", "commission", "fee", "swap", "profit"] as const;
type DealField = (typeof fields)[number];
type DealStatus = "execution" | "account" | "review";
type Deal = Readonly<{
  row: number;
  values: Record<DealField, string>;
  status: DealStatus;
  repeatedId: boolean;
}>;
type ReportCell = Readonly<{ text: string; spans?: boolean }>;
type ReportRow = readonly ReportCell[];

export type MetaTrader5ReportPreview =
  | Readonly<{ ok: false; reason: "structure" | "limit" }>
  | Readonly<{
      ok: true;
      deals: readonly Deal[];
      counts: Record<DealStatus, number>;
      repeatedIds: number;
      irregularRows: number;
      currency: string | null;
    }>;

const requiredFields: readonly DealField[] = ["time", "deal", "symbol", "type", "direction", "volume", "price", "order"];
const sectionNames = new Set(["orders", "deals", "positions", "working orders", "summary", "results", "details"]);
const accountTypes = new Set(["balance", "credit", "charge", "correction", "bonus", "commission", "daily commission", "monthly commission", "interest", "dividend", "tax"]);
const directions = new Set(["in", "out", "in/out", "out by"]);
const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const reportedTime = /^(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/;

function isReportedTime(value: string) {
  const match = reportedTime.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText = "00"] = match;
  const [year, month, day, hour, minute, second] = [yearText, monthText, dayText, hourText, minuteText, secondText].map(Number);
  if (year < 1 || hour > 23 || minute > 59 || second > 59) return false;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isReportedPositiveNumber(value: string) {
  return /^(?:\d+|\d{1,3}(?:[\u00a0\u202f ]\d{3})+)(?:[.,]\d+)?$/.test(value) && /[1-9]/.test(value);
}

export function decodeMetaTraderReport(bytes: ArrayBuffer) {
  const [first, second] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return new TextDecoder().decode(bytes);
}

function sectionName(row: ReportRow) {
  return row.length === 1 ? normalize(row[0].text) : "";
}

function reportCurrency(tables: readonly (readonly ReportRow[])[]) {
  const accounts = tables.flat().filter((row) => row.length === 2 && /^(account|konto):$/i.test(row[0].text));
  if (accounts.length !== 1) return null;
  return /^\d+\s*\(([A-Z]{3})(?=[\s,)])/u.exec(accounts[0][1].text)?.[1] ?? null;
}

function dealStatus(values: Deal["values"]): DealStatus {
  const type = normalize(values.type);
  if (!/^\d+$/.test(values.deal) || !isReportedTime(values.time)) return "review";
  if (accountTypes.has(type)) return "account";
  return (type === "buy" || type === "sell") && values.symbol
    && isReportedPositiveNumber(values.price) && isReportedPositiveNumber(values.volume)
    && /^\d+$/.test(values.order) && directions.has(normalize(values.direction))
    ? "execution"
    : "review";
}

/** Uses an inert template. Report nodes never leave its content fragment. */
export function parseMetaTrader5ReportHtml(html: string): MetaTrader5ReportPreview | null {
  const template = document.createElement("template");
  template.innerHTML = html;
  const tables = Array.from(template.content.querySelectorAll("table"), (table) =>
    Array.from(table.rows, (row) => Array.from(row.cells, (cell) => ({
      text: cell.textContent?.trim() ?? "",
      spans: cell.colSpan !== 1 || cell.rowSpan !== 1,
    }))),
  );
  return buildMetaTrader5ReportPreview(tables);
}

export function buildMetaTrader5ReportPreview(tables: readonly (readonly ReportRow[])[]): MetaTrader5ReportPreview | null {
  const sections = tables.flatMap((rows) => rows.flatMap((row, index) => sectionName(row) === "deals" ? [{ rows, index }] : []));
  if (!sections.length) return null;
  if (sections.length !== 1) return { ok: false, reason: "structure" };

  const { rows, index } = sections[0];
  const headerRow = rows[index + 1];
  if (!headerRow || headerRow.some((cell) => cell.spans)) return { ok: false, reason: "structure" };
  if (headerRow.length > CSV_IMPORT_LIMITS.maxColumns
    || headerRow.some((cell) => cell.text.length > CSV_IMPORT_LIMITS.maxCellCharacters)) return { ok: false, reason: "limit" };
  const headers = headerRow.map((cell) => normalize(cell.text));
  if (requiredFields.some((field) => !headers.includes(field))
    || fields.some((field) => headers.indexOf(field) !== headers.lastIndexOf(field))) {
    return { ok: false, reason: "structure" };
  }

  const columns = fields.map((field) => [field, headers.indexOf(field)] as const);
  const counts: Record<DealStatus, number> = { execution: 0, account: 0, review: 0 };
  const occurrences = new Map<string, number>();
  const deals: Omit<Deal, "repeatedId">[] = [];
  let irregularRows = 0;
  for (let rowIndex = index + 2; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    if (sectionNames.has(sectionName(row))) break;
    if (rowIndex - index - 1 > CSV_IMPORT_LIMITS.maxRows) return { ok: false, reason: "limit" };
    const cells = row.map((cell) => cell.text);
    if (cells.length > CSV_IMPORT_LIMITS.maxColumns
      || cells.some((cell) => cell.length > CSV_IMPORT_LIMITS.maxCellCharacters)) return { ok: false, reason: "limit" };
    if (!cells.some(Boolean) || /^(closed p\s*\/\s*l|closed profit\/loss):?$/i.test(cells[0])) continue;
    if (cells.length !== headers.length || row.some((cell) => cell.spans)) {
      irregularRows++;
      continue;
    }
    const values = Object.fromEntries(columns.map(([field, column]) => [field, cells[column] ?? ""])) as Deal["values"];
    const status = dealStatus(values);
    counts[status]++;
    if (/^\d+$/.test(values.deal)) occurrences.set(values.deal, (occurrences.get(values.deal) ?? 0) + 1);
    deals.push({ row: rowIndex - index - 1, status, values });
  }

  return {
    ok: true,
    deals: deals.map((deal) => ({ ...deal, repeatedId: (occurrences.get(deal.values.deal) ?? 0) > 1 })),
    counts,
    repeatedIds: [...occurrences.values()].filter((count) => count > 1).length,
    irregularRows,
    currency: reportCurrency(tables),
  };
}
