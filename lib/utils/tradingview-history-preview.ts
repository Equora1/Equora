import type { ParsedCsvData } from "@/lib/utils/trade-import";
import { resolveTradeTimeInputToIso } from "@/lib/utils/trade-time";

const requiredColumns = ["symbol", "side", "qty", "fill price", "closing time"] as const;
const optionalColumns = ["status", "order id"] as const;
const decimal = /^-?\d+(?:\.\d+)?$/;
const dateAndTime = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)(?: ?(Z|[+-]\d{2}:\d{2}))?$/i;

function normalizeHeader(header: string) {
  return header.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isTradingViewHistoryFile(headers: readonly string[]) {
  const normalized = new Set(headers.map(normalizeHeader));
  return requiredColumns.every((column) => normalized.has(column));
}

type HistoryRow = {
  row: number;
  symbol: string;
  side: string;
  quantity: string;
  price: string;
  closingTime: string;
  status: string;
  orderId: string;
  decision: "filled" | "review" | "other";
};

function isExportTimestamp(value: string) {
  const time = dateAndTime.exec(value);
  if (!time) return false;
  try {
    // Apply a temporary zone only to validate unzoned dates. The preview retains the original string.
    resolveTradeTimeInputToIso(time[1] + "T" + time[2] + (time[3] ?? "Z"), "");
    return true;
  } catch {
    return false;
  }
}

function classifyHistoryRow(row: Omit<HistoryRow, "decision">): HistoryRow["decision"] {
  const status = row.status.toLowerCase();
  if (status && status !== "filled") return "other";
  if (!status || !row.symbol || !["buy", "sell"].includes(row.side.toLowerCase())
    || !decimal.test(row.quantity) || !Number.isFinite(Number(row.quantity)) || Number(row.quantity) <= 0
    || !decimal.test(row.price) || !Number.isFinite(Number(row.price))
    || !isExportTimestamp(row.closingTime)) return "review";
  return "filled";
}

export function buildTradingViewHistoryPreview(file: ParsedCsvData) {
  const headerMap = new Map<string, string[]>();
  for (const header of file.headers) {
    // The shared CSV reader suffixes repeated column names with their occurrence number.
    const label = normalizeHeader(header).replace(/ \d+$/, "");
    const matches = headerMap.get(label) ?? [];
    matches.push(header);
    headerMap.set(label, matches);
  }
  const invalid = [...requiredColumns, ...optionalColumns].filter((column) => {
    const matches = headerMap.get(column) ?? [];
    const optional = column === "status" || column === "order id";
    if (matches.length === 0) return !optional;
    return matches.length !== 1 || normalizeHeader(matches[0]) !== column;
  });
  if (invalid.length) return { ok: false as const, invalid };

  const rows: HistoryRow[] = file.rows.map((record, index) => {
    const read = (name: string) => (record[headerMap.get(name)?.[0] ?? ""] ?? "").trim();
    const row = {
      row: index + 1, symbol: read("symbol"), side: read("side"), quantity: read("qty"),
      price: read("fill price"), closingTime: read("closing time"), status: read("status"), orderId: read("order id"),
    };
    return { ...row, decision: classifyHistoryRow(row) };
  });
  const counts = { filled: 0, review: 0, other: 0 };
  const orderCounts = new Map<string, number>();
  for (const row of rows) {
    counts[row.decision]++;
    if (row.orderId) orderCounts.set(row.orderId, (orderCounts.get(row.orderId) ?? 0) + 1);
  }
  const repeatedIds = [...orderCounts.values()].filter((count) => count > 1).length;
  return { ok: true as const, rows, counts, repeatedIds, hasOrderId: headerMap.has("order id") };
}
