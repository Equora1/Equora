import { describe, expect, it } from "vitest";
import { buildNinjaTraderTradePreview, isNinjaTraderTradesFile } from "@/lib/utils/ninjatrader-trade-preview";
import { parseCsvText } from "@/lib/utils/trade-import";

const headers = [
  "Trade number", "Instrument", "Account", "Market pos.", "Qty", "Entry price", "Exit price",
  "Entry time", "Exit time", "Profit", "Commission", "Clearing Fee", "Exchange Fee", "IP Fee", "NFA Fee",
];
const first = [
  "1", "MNQ 12-26", "TEST", "Long", "2", "20,000.00", "20,010.00", "11/28/2026 9:30:00 AM",
  "11/28/2026 9:35:00 AM", "$36.40", "$2.00", "$0.40", "$1.00", "$0.12", "$0.08",
];
const second = [
  "2", "MNQ 12-26", "TEST", "Long", "1", "20,000.00", "20,005.00", "11/28/2026 9:30:00 AM",
  "11/28/2026 9:50:00 AM", "$10.00", "$1.00", "$0.20", "$0.50", "$0.06", "$0.04",
];
const options = { format: "en-US", offset: "-05:00", usdConfirmed: true } as const;

function csv(records: string[][], columns = headers, delimiter = ",") {
  return parseCsvText("\uFEFF" + [columns, ...records]
    .map((row) => row.map((cell) => '"' + cell.replace(/"/g, '""') + '"').join(delimiter))
    .join("\r\n"));
}

function preview(records: string[][], overrides: Partial<Parameters<typeof buildNinjaTraderTradePreview>[1]> = {}) {
  const result = buildNinjaTraderTradePreview(csv(records), { ...options, ...overrides });
  if (!result.ok) throw new Error("Test file is missing expected columns");
  return result;
}

function replace(row: string[], fields: Record<string, string>) {
  return headers.map((field, index) => fields[field] ?? row[index]);
}

describe("NinjaTrader Trade Performance preview", () => {
  it("recognizes the Trades grid without using the filename", () => {
    expect(isNinjaTraderTradesFile(csv([first]).headers)).toBe(true);
    expect(isNinjaTraderTradesFile(["Trade #", "Entry time", "Exit time", "Market Position"])).toBe(true);
    expect(isNinjaTraderTradesFile(["Instrument", "E/X", "Time", "Execution ID"])).toBe(false);
    expect(isNinjaTraderTradesFile(["Instrument", "Date", "Profit"])).toBe(false);
  });

  it("preserves the exported partial closes and deducts all five cost fields once", () => {
    const result = preview([first, second]);
    expect(result).toMatchObject({ checkedCount: 2, totalCents: 4460, duplicates: 0 });
    expect(result.rows).toMatchObject([
      { tradeNumber: "1", account: "TEST", instrument: "MNQ 12-26", quantity: 2, direction: "long",
        openedAt: "2026-11-28T14:30:00.000Z", closedAt: "2026-11-28T14:35:00.000Z", entry: 20000,
        exit: 20010, feeCents: 360, reportedCents: 3640, netCents: 3640 },
      { tradeNumber: "2", quantity: 1, openedAt: "2026-11-28T14:30:00.000Z",
        closedAt: "2026-11-28T14:50:00.000Z", feeCents: 180, reportedCents: 1000, netCents: 820 },
    ]);
  });

  it("accepts explicit zoned times and short-side dollar losses in parentheses", () => {
    const row = replace(second, { "Market pos.": "Short", "Profit": "($11.80)",
      "Entry time": "2026-11-28T14:30:00Z", "Exit time": "2026-11-28T09:50:00-05:00" });
    expect(preview([row], { offset: "" }).rows[0]).toMatchObject({
      direction: "short", closedAt: "2026-11-28T14:50:00.000Z", netCents: -1180,
    });
  });

  it("uses the user's source format for German semicolon CSV with grouped prices", () => {
    const row = replace(first, { "Entry price": "20.000,00", "Exit price": "20.010,00",
      "Entry time": "28.11.2026 15:30:00", "Exit time": "28.11.2026 15:35:00", "Profit": "36,40 USD",
      "Commission": "2,00 $", "Clearing Fee": "0,40", "Exchange Fee": "1,00", "IP Fee": "0,12", "NFA Fee": "0,08",
    });
    expect(buildNinjaTraderTradePreview(csv([row], headers, ";"), {
      format: "de-DE", offset: "+01:00", usdConfirmed: true,
    })).toMatchObject({ checkedCount: 1, totalCents: 3640, rows: [{ openedAt: "2026-11-28T14:30:00.000Z" }] });
  });

  it("handles negative tick-aligned futures prices without changing the contract", () => {
    const row = replace(second, { Instrument: "MCL 12-26", "Entry price": "-5.01", "Exit price": "-5.00", Profit: "($0.80)" });
    expect(preview([row])).toMatchObject({ checkedCount: 1, totalCents: -80 });
  });

  it("ignores identical repeated rows but retains distinct trade numbers and accounts", () => {
    const result = preview([first, first, replace(first, { "Trade number": "3" }), replace(first, { Account: "TEST-2" })]);
    expect(result).toMatchObject({ duplicates: 1, checkedCount: 3, totalCents: 10920 });
  });

  it("blocks conflicting duplicates with the same account and report number", () => {
    const result = preview([first, replace(first, { Profit: "$40.00" }), second]);
    expect(result).toMatchObject({ checkedCount: 1, totalCents: null, duplicates: 0,
      rows: [{ issue: "conflict", netCents: null }, { issue: "conflict", netCents: null }, { issue: null, netCents: 820 }] });
  });

  it.each([
    ["Clearing Fee", "", "fees"],
    ["IP Fee", "-0.12", "fees"],
    ["Exit price", "20010.01", "tick"],
    ["Exit price", "2e4", "row"],
    ["Qty", "1.25", "row"],
    ["Account", "", "row"],
    ["Trade number", "Subtotal", "row"],
    ["Profit", "36.40 EUR", "pnl"],
    ["Profit", "$36.41", "pnl"],
    ["Profit", "$11.00", "pnl"],
    ["Instrument", "FDAX 12-26", "contract"],
    ["Instrument", "NQ1!", "contract"],
    ["Instrument", "UNKNOWN 12-26", "contract"],
    ["Entry time", "2/29/2026 9:30:00 AM", "time"],
    ["Entry time", "11/28/2026 13:30:00 AM", "time"],
    ["Exit time", "11/28/2026 9:25:00 AM", "time"],
    ["Exit time", "2026-11-28T09:50:00-00:00", "offset"],
  ])("flags %s = %s for review (%s)", (field, value, issue) => {
    expect(preview([replace(first, { [field]: value })])).toMatchObject({
      checkedCount: 0, totalCents: null, rows: [{ issue, netCents: null }],
    });
  });

  it.each(["", "-00:00", "+14:01", "+01:60"])("does not guess the offset for unzoned times (%s)", (offset) => {
    expect(preview([first], { offset }).rows[0]).toMatchObject({ issue: "offset", openedAt: null, netCents: null });
  });

  it("does not label the result as USD until explicitly confirmed", () => {
    expect(preview([first], { usdConfirmed: false }).rows[0]).toMatchObject({
      issue: "currency", reportedCents: null, feeCents: null, netCents: null,
    });
  });

  it("distinguishes a missing cost column from a zero-cost export", () => {
    expect(buildNinjaTraderTradePreview(csv([first.slice(0, -1)], headers.slice(0, -1)), options))
      .toMatchObject({ checkedCount: 0, rows: [{ issue: "fees", feeCents: null }] });
    const row = replace(first, { "Exit price": "20000", "Profit": "$0.00", "Commission": "0",
      "Clearing Fee": "0", "Exchange Fee": "0", "IP Fee": "0", "NFA Fee": "0" });
    expect(preview([row])).toMatchObject({ checkedCount: 1, totalCents: 0 });
  });

  it("rejects a missing or repeated required column instead of selecting one arbitrarily", () => {
    expect(buildNinjaTraderTradePreview(csv([], headers.filter((header) => header !== "Profit")), options))
      .toMatchObject({ ok: false, missing: ["profit"] });
    expect(buildNinjaTraderTradePreview(csv([], [...headers, "Profit"]), options))
      .toMatchObject({ ok: false, missing: ["profit"] });
  });

  it("keeps an empty export distinct from a net result of zero", () => {
    expect(preview([])).toMatchObject({ rows: [], checkedCount: 0, totalCents: null });
  });
});
