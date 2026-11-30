import type { ParsedCsvData } from "@/lib/utils/trade-import";
import { resolveTradeTimeInputToIso } from "@/lib/utils/trade-time";

const columns = [
  "symbol", "qty", "buyFillId", "sellFillId", "buyPrice", "sellPrice",
  "boughtTimestamp", "soldTimestamp", "pnl",
] as const;
type Column = (typeof columns)[number];
type Issue = "values" | "times" | "duplicate";

const fillId = /^[1-9]\d*$/;
const price = /^[+-]?\d+(?:\.\d+)?$/;
const money = String.raw`(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?`;
const reportPnl = new RegExp(`^(?:[+-]?\\$?${money}|\\$[+-]${money}|\\$?\\(\\$?${money}\\))$`);
const exportTime = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2})$/;
const isoTime = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?)(Z|[+-]\d{2}:\d{2})?$/i;

function normalizeHeader(header: string) {
  return header.trim().toLowerCase().replace(/ \d+$/, "");
}

export function isTradovatePerformanceFile(headers: readonly string[]) {
  const names = new Set(headers.map(normalizeHeader));
  return (names.has("buyfillid") && names.has("sellfillid"))
    || (names.has("boughttimestamp") && names.has("soldtimestamp"));
}

function findColumn(headers: readonly string[], column: Column) {
  // A repeated header receives a numeric suffix in the shared CSV reader.
  const name = column.toLowerCase();
  const matches = headers.filter((header) => normalizeHeader(header) === name);
  return matches.length === 1 && matches[0].trim().toLowerCase() === name ? matches[0] : null;
}

function readTime(value: string) {
  const regional = exportTime.exec(value.replace(/\s+/g, " "));
  const iso = isoTime.exec(value);
  if (!regional && !iso) return null;
  const pad = (number: string) => number.padStart(2, "0");
  const wallTime = regional
    ? `${regional[3]}-${pad(regional[1])}-${pad(regional[2])}T${pad(regional[4])}:${regional[5]}:${regional[6]}`
    : `${iso?.[1]}T${iso?.[2]}`;
  const zone = iso?.[3]?.toUpperCase();
  const offset = zone && /^([+-])(\d{2}):(\d{2})$/.exec(zone);
  if (offset && (zone === "-00:00" || +offset[3] >= 60 || +offset[2] * 60 + +offset[3] > 840)) return null;
  try {
    // A zone-free value uses UTC only as a calendar sort key. It is never saved as an instant.
    const key = Date.parse(resolveTradeTimeInputToIso(wallTime + (zone ?? "Z"), ""));
    return { key, zoned: !!zone };
  } catch {
    return null;
  }
}

export function buildTradovatePerformancePreview(file: ParsedCsvData) {
  const mapping = new Map(columns.map((column) => [column, findColumn(file.headers, column)]));
  const invalid = columns.filter((column) => !mapping.get(column));
  if (invalid.length) return { ok: false as const, invalid };

  const pairCounts = new Map<string, number>();
  const pairs = file.rows.map((record, index) => {
    const read = (column: Column) => (record[mapping.get(column)!] ?? "").trim();
    const buyId = read("buyFillId");
    const sellId = read("sellFillId");
    const symbol = read("symbol");
    const buyTime = read("boughtTimestamp");
    const sellTime = read("soldTimestamp");
    const qty = read("qty");
    const buyPrice = read("buyPrice");
    const sellPrice = read("sellPrice");
    const pnl = read("pnl");
    const bought = readTime(buyTime);
    const sold = readTime(sellTime);
    const hasPair = fillId.test(buyId) && fillId.test(sellId) && buyId !== sellId;
    const pair = hasPair ? `${buyId}:${sellId}` : null;
    if (pair) pairCounts.set(pair, (pairCounts.get(pair) ?? 0) + 1);

    const comparable = bought && sold && bought.zoned === sold.zoned && bought.key !== sold.key;
    const direction = comparable ? (bought.key < sold.key ? "long" : "short") : null;
    const provisional = !!(comparable && !bought.zoned);
    let issue: Issue | null = null;
    if (!symbol || !hasPair || !fillId.test(qty) || !Number.isSafeInteger(Number(qty))
      || ![buyPrice, sellPrice].every((value) => price.test(value) && Number.isFinite(Number(value)))
      || !reportPnl.test(pnl)) issue = "values";
    else if (!comparable) issue = "times";

    return { index: index + 1, symbol, qty, buyPrice, sellPrice, buyTime, sellTime, pnl, direction, provisional, issue, pair };
  });

  const rows = pairs.map(({ pair, issue, ...row }) => ({
    ...row,
    issue: pair && (pairCounts.get(pair) ?? 0) > 1 ? "duplicate" as const : issue,
  }));
  return { ok: true as const, rows };
}
