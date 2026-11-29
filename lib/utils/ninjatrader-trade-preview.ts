import { futuresCalculatorContracts } from "@/lib/utils/futures-contracts";
import type { ParsedCsvData } from "@/lib/utils/trade-import";
import { resolveTradeTimeInputToIso } from "@/lib/utils/trade-time";

const tradeNumberAliases = ["trade number", "trade #"];
const directionAliases = ["market pos", "market position"];
const feeNames = ["commission", "clearing fee", "exchange fee", "ip fee", "nfa fee"];
const fieldAliases = [
  tradeNumberAliases, ["account"], ["instrument"], directionAliases, ["qty", "quantity"],
  ["entry price"], ["exit price"], ["entry time"], ["exit time"], ["profit"],
] as const;

export type NinjaTraderFormat = "en-US" | "de-DE";
type PreviewOptions = {
  format: NinjaTraderFormat;
  offset: string;
  usdConfirmed: boolean;
};

type Issue = "row" | "time" | "offset" | "currency" | "contract" | "tick" | "fees" | "pnl" | "conflict";
type PreviewRow = {
  index: number;
  tradeNumber: string;
  account: string;
  instrument: string;
  direction: "long" | "short" | null;
  quantity: number | null;
  entry: number | null;
  exit: number | null;
  openedAt: string | null;
  closedAt: string | null;
  reportedCents: number | null;
  feeCents: number | null;
  netCents: number | null;
  issue: Issue | null;
};

export function isNinjaTraderTradesFile(headers: readonly string[]) {
  const normalized = headers.map(normalizeHeader);
  return [tradeNumberAliases, directionAliases, ["entry time"], ["exit time"]]
    .every((aliases) => normalized.some((header) => aliases.includes(header)));
}

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/[.]/g, "").replace(/\s+/g, " ");
}

function findUniqueColumn(headers: readonly string[], aliases: readonly string[]) {
  // The common reader appends a number to repeated headers.
  const matches = headers.filter((header) => {
    const normalized = normalizeHeader(header);
    return aliases.includes(normalized) || aliases.includes(normalized.replace(/ \d+$/, ""));
  });
  return matches.length === 1 && aliases.includes(normalizeHeader(matches[0])) ? matches[0] : null;
}

function readNumber(value: string, format: NinjaTraderFormat, money = false) {
  let input = value.trim().replace(/\u2212/g, "-");
  const parenthesized = /^\(.*\)$/.test(input);
  if (money && parenthesized) input = input.slice(1, -1).trim();
  if (money) input = input.replace(/^([+-]?)\s*(?:US\$|\$|USD\s+)\s*/i, "$1").replace(/\s+(?:USD|US\$|\$)$/i, "");
  if (parenthesized && /^[+-]/.test(input)) return null;
  const pattern = format === "en-US"
    ? /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/
    : /^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/;
  if (!pattern.test(input)) return null;
  const decimal = format === "en-US" ? input.replace(/,/g, "") : input.replace(/\./g, "").replace(",", ".");
  const [whole, fraction = ""] = decimal.split(".");
  const places = money ? 2 : 4;
  if (fraction.length > places) return null;
  const units = Number(whole + fraction.padEnd(places, "0"));
  if (!Number.isSafeInteger(units * 2)) return null;
  return parenthesized ? -units : units;
}

function validOffset(input: string) {
  const match = /^[+-](\d{2}):(\d{2})$/.exec(input);
  return !!match && input !== "-00:00" && +match[2] < 60 && +match[1] * 60 + +match[2] <= 840;
}

function readTime(value: string, { format, offset }: PreviewOptions) {
  const input = value.trim().replace(/\s+/g, " ");
  const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(Z|[+-]\d{2}:\d{2})?$/i.exec(input);
  const dayFirst = format === "de-DE";
  const regional = dayFirst
    ? /^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(input)
    : /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?(?: (AM|PM))?$/i.exec(input);
  let wallTime: string;
  if (iso) {
    wallTime = `${iso[1]}T${iso[2]}`;
  } else if (regional) {
    const [first, second, year, hourText, minute, secondText = "00", meridiem] = regional.slice(1);
    const day = dayFirst ? first : second;
    const month = dayFirst ? second : first;
    let hour = +hourText;
    if (meridiem) {
      if (hour < 1 || hour > 12) return { issue: "time" } as const;
      hour = hour % 12 + (meridiem.toUpperCase() === "PM" ? 12 : 0);
    }
    const pad = (part: number | string) => String(part).padStart(2, "0");
    wallTime = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${minute}:${secondText}`;
  } else {
    return { issue: "time" } as const;
  }

  const zone = (iso?.[3] ?? offset).trim().toUpperCase();
  if (zone !== "Z" && !validOffset(zone)) return { issue: "offset" } as const;
  try {
    const time = resolveTradeTimeInputToIso(wallTime + zone, "");
    return time.length === 24 && !time.startsWith("0000-") ? { time } as const : { issue: "time" } as const;
  } catch {
    return { issue: "time" } as const;
  }
}

export function buildNinjaTraderTradePreview(file: ParsedCsvData, options: PreviewOptions) {
  const required = fieldAliases.map((aliases) => findUniqueColumn(file.headers, aliases));
  const missing = fieldAliases.filter((_, index) => !required[index]).map(([label]) => label);
  if (missing.length) return { ok: false as const, missing };
  const feeColumns = feeNames.map((name) => findUniqueColumn(file.headers, [name]));
  const rows: PreviewRow[] = [];
  const groups = new Map<string, { row: PreviewRow; signature: string; repeats: number }>();
  for (const [index, source] of file.rows.entries()) {
    const values = required.map((column) => source[column!] ?? "");
    const fees = feeColumns.map((column) => column ? source[column] ?? "" : "");
    const [tradeNumber, account, instrument, side, size, entryPrice, exitPrice, entryTime, exitTime, reported] = values;
    const direction = side.toLowerCase() === "long" ? "long" : side.toLowerCase() === "short" ? "short" : null;
    const quantity = /^\d+$/.test(size) && Number.isSafeInteger(+size) && +size > 0 ? +size : null;
    const entryUnits = readNumber(entryPrice, options.format);
    const exitUnits = readNumber(exitPrice, options.format);
    const openedAt = readTime(entryTime, options);
    const closedAt = readTime(exitTime, options);
    const reportedCents = options.usdConfirmed ? readNumber(reported, options.format, true) : null;
    const costs = fees.map((fee) => readNumber(fee, options.format, true));
    const feeCents = options.usdConfirmed && costs.every((cost): cost is number => cost !== null && cost >= 0)
      ? costs.reduce((sum, cost) => sum + cost, 0) : null;
    const row: PreviewRow = {
      index: index + 1, tradeNumber, account, instrument, direction, quantity,
      entry: entryUnits === null ? null : entryUnits / 10_000,
      exit: exitUnits === null ? null : exitUnits / 10_000,
      openedAt: openedAt.time ?? null, closedAt: closedAt.time ?? null,
      reportedCents, feeCents: Number.isSafeInteger(feeCents) ? feeCents : null,
      netCents: null, issue: null,
    };
    if (!/^\d+$/.test(tradeNumber) || !account || !instrument) {
      row.issue = "row";
      rows.push(row);
      continue;
    }

    const key = JSON.stringify([account, tradeNumber.replace(/^0+(?=\d)/, "")]);
    const signature = JSON.stringify([values, fees]);
    const previous = groups.get(key);
    if (previous) {
      if (previous.signature === signature) {
        previous.repeats++;
      } else {
        previous.row.issue = row.issue = "conflict";
        previous.row.netCents = null;
        rows.push(row);
      }
      continue;
    }
    groups.set(key, { row, signature, repeats: 0 });
    rows.push(row);
    const symbol = /^([A-Z][A-Z0-9]*) (?:0[1-9]|1[0-2])-\d{2}$/i.exec(instrument)?.[1].toUpperCase();
    const contract = futuresCalculatorContracts.find((item) => item.symbol === symbol && item.currency === "USD");
    if (!direction || quantity === null || entryUnits === null || exitUnits === null) row.issue = "row";
    else if (openedAt.issue || closedAt.issue) row.issue = openedAt.issue ?? closedAt.issue ?? "time";
    else if (!row.openedAt || !row.closedAt || row.closedAt < row.openedAt) row.issue = "time";
    else if (!options.usdConfirmed) row.issue = "currency";
    else if (!contract) row.issue = "contract";
    else {
      const tick = Math.round(contract.tickSize * 10_000);
      if (entryUnits % tick || exitUnits % tick) row.issue = "tick";
      else if (row.feeCents === null) row.issue = "fees";
      else {
        const ticks = (BigInt(exitUnits) - BigInt(entryUnits)) / BigInt(tick);
        const gross = Number(ticks * BigInt(direction === "long" ? quantity : -quantity) * BigInt(contract.tickValueCents));
        const net = gross - row.feeCents;
        // Depending on the report settings, Profit may include costs already.
        if (!Number.isSafeInteger(gross) || !Number.isSafeInteger(net) || (reportedCents !== gross && reportedCents !== net)) row.issue = "pnl";
        else row.netCents = net;
      }
    }
  }
  const duplicates = [...groups.values()].reduce((total, { repeats }) => total + repeats, 0);
  const checkedRows = rows.filter((row) => row.netCents !== null);
  const netTotal = checkedRows.reduce((total, row) => total + BigInt(row.netCents!), BigInt(0));
  const totalCents = rows.length > 0 && checkedRows.length === rows.length && Number.isSafeInteger(Number(netTotal))
    ? Number(netTotal) : null;
  return { ok: true as const, rows, duplicates, totalCents, checkedCount: checkedRows.length };
}
