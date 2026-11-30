import { describe, expect, it } from "vitest";
import { parseCsvText } from "@/lib/utils/trade-import";
import { buildTradovatePerformancePreview, isTradovatePerformanceFile } from "@/lib/utils/tradovate-performance-preview";

const header = "symbol,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp";
const purchase = "11/27/2026 9:30:02";
const sale = "11/27/2026 9:31:12";
const first = ["MNQZ6", "9007199254740995", "202", "1", "20100.00", "20106.00", "$12.00", purchase, sale];
const second = ["MNQZ6", first[1], "203", "1", "20100.00", "20114.00", "$28.00", purchase, "11/27/2026 9:35:30"];
const short = ["MGCZ6", "205", "204", "1", "3966.3", "3965.1", "$(12.00)", "11/27/2026 10:15:07", "11/27/2026 10:12:29"];
const parse = (...rows: string[][]) => parseCsvText([header, ...rows.map((row) => row.join(","))].join("\n"));
const preview = (...rows: string[][]) => buildTradovatePerformancePreview(parse(...rows));

describe("Tradovate Performance report preview", () => {
  it("routes a report with distinctive fill pairs or timestamps, even when a column is missing", () => {
    expect(isTradovatePerformanceFile([" BUYFILLID ", "sellFillId", "qty"])).toBe(true);
    expect(isTradovatePerformanceFile(["boughtTimestamp", "soldTimestamp", "buyPrice"])).toBe(true);
    expect(isTradovatePerformanceFile(["symbol", "Side", "Qty", "Fill Price", "Closing Time"])).toBe(false);
    expect(isTradovatePerformanceFile(["Trade number", "entry time", "exit time"])).toBe(false);
  });

  it("shows the two partial exits and the short as separate source rows", () => {
    expect(preview(first, second, short)).toMatchObject({ ok: true, rows: [
      { index: 1, direction: "long", pnl: "$12.00", buyTime: purchase, issue: null, provisional: true },
      { index: 2, direction: "long", pnl: "$28.00", issue: null },
      { index: 3, direction: "short", pnl: "$(12.00)", issue: null, provisional: true },
    ] });
  });

  it("flags both occurrences of a repeated complete pair while keeping a distinct partial exit", () => {
    const reexported = first.with(6, "$12.10");
    expect(preview(first, second, reexported)).toMatchObject({ ok: true, rows: [
      { issue: "duplicate", pnl: "$12.00" }, { issue: null }, { issue: "duplicate", pnl: "$12.10" },
    ] });
  });

  it("keeps distinct large IDs exact and permits negative futures prices", () => {
    const earlierId = first.with(1, "9007199254740992");
    const laterId = first.with(1, "9007199254740993").with(4, "-15.99");
    expect(preview(earlierId, laterId)).toMatchObject({ ok: true, rows: [
      { issue: null }, { issue: null, buyPrice: "-15.99" },
    ] });
  });

  it("compares zoned times using the actual offset and retains the reported fields", () => {
    const buy = "2026-11-27T09:30:02-05:00";
    const sell = "2026-11-27T10:31:12-03:00";
    expect(preview(first.with(7, buy).with(8, sell))).toMatchObject({
      rows: [{ direction: "short", provisional: false, issue: null, buyTime: buy, sellTime: sell }],
    });
  });

  it.each([
    [sale, sale],
    ["2026-11-27T14:31:12Z", "2026-11-27T09:31:12-05:00"],
    [purchase, "2026-11-27T14:31:12Z"],
    ["02/29/2026 09:30:02", sale],
    ["11/27/2026 24:30:02", sale],
    ["2026-11-27T09:30:02-00:00", "2026-11-27T14:31:12Z"],
    ["2026-11-27T09:30:02+14:01", "2026-11-27T14:31:12Z"],
  ])("marks incomparable times %s and %s for review", (buy, sell) => {
    expect(preview(first.with(7, buy).with(8, sell))).toMatchObject({
      rows: [{ direction: null, provisional: false, issue: "times" }],
    });
  });

  it.each([[3, "0"], [3, "0.5"], [4, "1e4"], [6, ""], [6, "EUR 12.00"], [6, "12.011"], [2, first[1]]])(
    "marks incomplete or unsupported values for review at column %i",
    (index, value) => {
      expect(preview(first.with(index, value))).toMatchObject({ rows: [{ issue: "values" }] });
    },
  );

  it("handles quoted group separators, accounting negatives and zero without changing the file values", () => {
    const usd = first.with(6, '"$(1,024.50)"');
    const flat = second.with(6, "$0.00");
    expect(preview(usd, flat)).toMatchObject({ rows: [{ pnl: "$(1,024.50)", issue: null }, { pnl: "$0.00", issue: null }] });
  });

  it("rejects headers that are missing or repeated without guessing a column", () => {
    const duplicate = parseCsvText(header + ",buyFillId");
    expect(buildTradovatePerformancePreview(duplicate)).toEqual({ ok: false, invalid: ["buyFillId"] });
    const missing = parseCsvText(header.replace("buyPrice,", ""));
    expect(buildTradovatePerformancePreview(missing)).toEqual({ ok: false, invalid: ["buyPrice"] });
  });

  it("reports a valid empty export", () => {
    expect(preview()).toEqual({ ok: true, rows: [] });
  });
});
