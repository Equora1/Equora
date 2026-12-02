import { IQ_CAPITAL_IMPORT_PRESET, type CsvImportDraft, type CsvImportSourceManifestRow, type ParsedCsvData } from "@/lib/utils/trade-import";
import { resolveTradeTimeInputToIso } from "@/lib/utils/trade-time";

export const iqCapitalExportTimeZones = ["Europe/Berlin", "Europe/London", "America/Chicago", "America/New_York", "UTC"] as const;
export type IqCapitalExportTimeZone = (typeof iqCapitalExportTimeZones)[number];
export type IqCapitalReportKind = "trades" | "fills" | "mixed";

const tradeColumns = [
  "Provider", "Provider Account", "Trade Id", "Contract", "Quantity",
  "Entry Order Id", "Entry Date/Time", "Entry Price", "Exit Order Id", "Exit Date/Time",
  "Exit Price", "Net PnL", "Commissions",
] as const;
type TradeColumn = (typeof tradeColumns)[number];
type Issue = "provider" | "values" | "amounts" | "times" | "duplicate";

const idPattern = /^[1-9]\d*$/;
const signedInteger = /^[+-]?\d+$/;
const decimal = /^[+-]?\d+(?:[,.]\d+)?$/;
const wallTime = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/;
const hourMilliseconds = 3_600_000;

function normalizeHeader(header: string) {
  return header.trim().toLowerCase().replace(/\s+/g, " ");
}

function baseHeader(header: string) {
  // The shared CSV reader adds a numeric suffix to exact repeats.
  return normalizeHeader(header).replace(/ \d+$/, "");
}

export function detectIqCapitalReport(headers: readonly string[]): IqCapitalReportKind | null {
  const names = new Set(headers.map(baseHeader));
  if (!names.has("provider account") && !(names.has("account") && names.has("provider"))) return null;
  const trades = names.has("trade id") && (names.has("entry order id") || names.has("exit order id"))
    || names.has("entry date/time") && names.has("exit date/time");
  const fills = names.has("fill id") && (names.has("order id") || names.has("date/time"));
  if (trades && fills) return "mixed";
  if (trades) return "trades";
  return fills ? "fills" : null;
}

function findColumn(headers: readonly string[], column: TradeColumn) {
  const normalized = normalizeHeader(column);
  const matches = headers.filter((header) => baseHeader(header) === normalized);
  return matches.length === 1 && normalizeHeader(matches[0]) === normalized ? matches[0] : null;
}

function readDecimal(value: string) {
  if (!decimal.test(value)) return null;
  const canonical = value.replace(",", ".");
  return Number.isFinite(Number(canonical)) ? canonical : null;
}

function readWallTime(value: string) {
  if (!wallTime.test(value)) return null;
  try {
    // UTC is used here only to validate and compare calendar fields.
    return Date.parse(resolveTradeTimeInputToIso(value.replace(" ", "T") + "Z", ""));
  } catch {
    return null;
  }
}

function offsetAt(formatter: Intl.DateTimeFormat, instant: number) {
  const label = formatter.formatToParts(instant).find((part) => part.type === "timeZoneName")?.value;
  if (label === "GMT") return 0;
  const offset = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(label ?? "");
  if (!offset) return null;
  const seconds = Number(offset[2]) * 3600 + Number(offset[3]) * 60 + Number(offset[4] ?? 0);
  return (offset[1] === "-" ? -seconds : seconds) * 1000;
}

function resolveInZone(calendarTime: number | null, formatter: Intl.DateTimeFormat | undefined) {
  if (calendarTime === null || !formatter) return null;
  const offsets = new Set([-36, 0, 36].map((hours) => offsetAt(formatter, calendarTime + hours * hourMilliseconds)));
  const matches = [...offsets].flatMap((offset) => {
    if (offset === null) return [];
    const instant = calendarTime - offset;
    return offsetAt(formatter, instant) === offset ? [instant] : [];
  });
  // A clock change can yield zero matching instants or two matching instants.
  if (matches.length !== 1) return null;
  const iso = new Date(matches[0]).toISOString();
  return iso.length === 24 && !iso.startsWith("0000-") ? iso : null;
}

function readIqCapitalTrades(file: ParsedCsvData, timeZone?: IqCapitalExportTimeZone) {
  const mapping = new Map(tradeColumns.map((column) => [column, findColumn(file.headers, column)]));
  const invalid = tradeColumns.filter((column) => !mapping.get(column));
  if (invalid.length) return { ok: false as const, invalid };

  const formatter = timeZone && iqCapitalExportTimeZones.includes(timeZone)
    ? new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    : undefined;
  const identities = new Map<string, number>();
  const accounts = new Set<string>();
  const trades = file.rows.map((record, index) => {
    const read = (column: TradeColumn) => (record[mapping.get(column)!] ?? "").trim();
    const supportedProvider = read("Provider").toLowerCase() === "tradovate";
    const account = read("Provider Account");
    const tradeId = read("Trade Id");
    const identity = supportedProvider && account && idPattern.test(tradeId) ? JSON.stringify([account, tradeId]) : null;
    if (supportedProvider && account) accounts.add(account);
    if (identity) identities.set(identity, (identities.get(identity) ?? 0) + 1);

    const contract = read("Contract");
    const rawQuantity = read("Quantity");
    const signedQuantity = Number(rawQuantity);
    const quantity = signedInteger.test(rawQuantity) && Number.isSafeInteger(signedQuantity) && signedQuantity !== 0
      ? Math.abs(signedQuantity)
      : null;
    const side = quantity === null ? null : signedQuantity > 0 ? "long" : "short";
    const entryOrder = read("Entry Order Id");
    const exitOrder = read("Exit Order Id");
    const entryPrice = readDecimal(read("Entry Price"));
    const exitPrice = readDecimal(read("Exit Price"));
    const netPnl = readDecimal(read("Net PnL"));
    const commissions = readDecimal(read("Commissions"));
    const entryTime = read("Entry Date/Time");
    const exitTime = read("Exit Date/Time");
    const entryWall = readWallTime(entryTime);
    const exitWall = readWallTime(exitTime);
    const entryUtc = resolveInZone(entryWall, formatter);
    const exitUtc = resolveInZone(exitWall, formatter);
    const timeIssue = formatter
      ? !entryUtc || !exitUtc || Date.parse(exitUtc) < Date.parse(entryUtc)
      : entryWall === null || exitWall === null || exitWall < entryWall;

    const issues: Issue[] = [];
    if (!supportedProvider) issues.push("provider");
    if (!account || !idPattern.test(tradeId) || !idPattern.test(entryOrder) || !idPattern.test(exitOrder)
      || entryOrder === exitOrder || !contract || quantity === null || entryPrice === null || exitPrice === null) issues.push("values");
    if (netPnl === null || commissions === null) issues.push("amounts");
    if (timeIssue) issues.push("times");

    return {
      row: index + 1, contract, side, quantity, entryPrice, exitPrice,
      entryTime, exitTime, entryUtc, exitUtc, netPnl, commissions, issues, identity,
    };
  });

  const rows = trades.map(({ issues, ...row }) => ({
    ...row,
    issues: row.identity && (identities.get(row.identity) ?? 0) > 1 ? [...issues, "duplicate" as const] : issues,
  }));
  return { ok: true as const, rows, multipleAccounts: accounts.size > 1 };
}

export function buildIqCapitalTradePreview(file: ParsedCsvData, timeZone?: IqCapitalExportTimeZone) {
  const parsed = readIqCapitalTrades(file, timeZone);
  if (!parsed.ok) return parsed;
  return { ...parsed, rows: parsed.rows.map(({ identity, ...row }) => row) };
}

export async function buildIqCapitalTradeDrafts(file: ParsedCsvData, timeZone: IqCapitalExportTimeZone) {
  const parsed = readIqCapitalTrades(file, timeZone);
  if (!parsed.ok || !parsed.rows.length || parsed.multipleAccounts) return null;

  const rows: CsvImportDraft[] = [];
  const sourceRows: CsvImportSourceManifestRow[] = [];
  const encoder = new TextEncoder();
  for (const trade of parsed.rows) {
    if (trade.issues.length || !trade.identity || !trade.entryUtc || !trade.exitUtc || !trade.side
      || trade.quantity === null || trade.netPnl === null || trade.commissions === null) return null;
    // Persist a source fingerprint without transmitting the provider account or original trade ID.
    const key = await crypto.subtle.digest("SHA-256", encoder.encode("equora-iq-capital-trade-v1\0" + trade.identity));
    const identity = Array.from(new Uint8Array(key), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const rowNumber = trade.row + 1;
    const fees = trade.commissions.startsWith("-") ? trade.commissions.slice(1) : "-" + trade.commissions.replace(/^\+/, "");
    rows.push({
      rowNumber,
      importPreset: IQ_CAPITAL_IMPORT_PRESET,
      date: trade.entryUtc,
      closedAt: trade.exitUtc,
      market: trade.contract,
      direction: trade.side,
      positionSize: String(trade.quantity),
      entry: trade.entryPrice,
      exit: trade.exitPrice,
      netPnL: trade.netPnl,
      fees,
      instrumentType: "futures",
      sourceIdentity: { header: "Trade Id", kind: "iq_trade_id", value: identity },
    });
    sourceRows.push({ rowNumber, previewStatus: "importable", selected: true });
  }
  return { rows, sourceRows };
}
