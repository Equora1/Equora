import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MetaTrader5FilePreview } from "@/components/trades/metatrader5-file-preview";
import type { JournalLocale } from "@/lib/i18n/journal";
import { buildMetaTrader5ReportPreview, decodeMetaTraderReport } from "@/lib/utils/metatrader5-report-preview";
import { CSV_IMPORT_LIMITS } from "@/lib/utils/trade-import";

const { getLocale } = vi.hoisted(() => ({ getLocale: vi.fn<() => JournalLocale>(() => "de") }));
vi.mock("@/components/layout/journal-locale-provider", () => ({ useJournalLocale: getLocale }));

const headings = ["Time", "Deal", "Symbol", "Type", "Direction", "Volume", "Price", "Order", "Commission", "Fee", "Swap", "Profit"];
const longTicket = "900000000000001003";
const fill = ["2026.11.27 14:30:02", longTicket, "EURUSD", "buy", "in", "0.40", "1.08750", "9001", "-1.20", "0.00", "0.25", "0.00"];
const rows = (...values: string[][]): { text: string; spans?: boolean }[][] => values.map((row) => row.map((text) => ({ text })));
const report = (...deals: string[][]) => buildMetaTrader5ReportPreview([rows(["Account:", "100001 (USD, Synthetic)"], ["Deals"], headings, ...deals)]);

describe("MT5 report preview", () => {
  it("preserves separate deals of one order, precision and source times", () => {
    const second = fill.map((value, index) => index === 1 ? "900000000000001004" : value);
    const result = report(fill, second);

    expect(result).toMatchObject({ ok: true, counts: { execution: 2, account: 0, review: 0 }, repeatedIds: 0, currency: "USD" });
    if (!result?.ok) throw new Error("Expected a valid deal report");
    expect(result.deals.map((deal) => deal.values.deal)).toEqual([longTicket, "900000000000001004"]);
    expect(result.deals[0].values).toMatchObject({ time: fill[0], volume: "0.40", price: "1.08750", order: "9001", commission: "-1.20", fee: "0.00", swap: "0.25", profit: "0.00" });
  });

  it("shows duplicate tickets, incomplete executions and account movements individually", () => {
    const result = report(fill, fill, fill.with(1, "999").with(6, ""), [fill[0], "1001", "", "balance", "", "", "", "", "", "", "", "100.00"]);

    expect(result).toMatchObject({ ok: true, counts: { execution: 2, account: 1, review: 1 }, repeatedIds: 1 });
    if (!result?.ok) throw new Error("Expected a valid deal report");
    expect(result.deals.map((deal) => deal.repeatedId)).toEqual([true, true, false, false]);
    expect(result.deals[2].values.price).toBe("");
    expect(result.deals[3].values.profit).toBe("100.00");
  });

  it.each([
    [0, "yesterday"], [0, "2026.02.30 12:52:00"], [0, "2026.11.27 25:00:00"],
    [0, "2026.11.27 10:61:00"], [0, "2026.11.27 10:20:60"], [1, "external-ticket"],
    [3, "unknown"], [4, ""], [5, "0.00"], [5, "1.2.3"], [6, "price unavailable"],
    [6, "12 34,56"], [6, "1,234.56"], [7, ""],
  ] as const)("marks an invalid required field at index %i for review", (index, value) => {
    expect(report(fill.with(index, value))).toMatchObject({ ok: true, counts: { review: 1, execution: 0 } });
  });

  it("accepts an actual leap day and preserves supported locale-formatted numbers", () => {
    const time = "2028.02.29 16:22";
    const volume = "0,40";
    const price = "12\u00a0345,67";
    expect(report(fill.with(0, time).with(5, volume).with(6, price))).toMatchObject({
      ok: true, counts: { execution: 1 }, deals: [{ values: { time, volume, price } }],
    });
  });

  it("maps reordered columns and keeps optional costs missing", () => {
    const order = [7, 0, 2, 4, 3, 5, 1, 6, 11];
    const result = buildMetaTrader5ReportPreview([rows(["Deals"], order.map((key) => headings[key]), order.map((key) => fill[key]))]);

    expect(result).toMatchObject({ ok: true, currency: null, deals: [{ values: { order: "9001", commission: "", fee: "", swap: "", profit: "0.00" } }] });
  });

  it("ignores other sections and totals and counts structurally irregular data", () => {
    const result = buildMetaTrader5ReportPreview([rows(["Orders"], headings, fill, ["Deals"], headings, fill, ["Closed P/L:", "52.00"], ["Unexpected", "Row"], ["Positions"], headings, fill)]);

    expect(result).toMatchObject({ ok: true, counts: { execution: 1 }, irregularRows: 1, repeatedIds: 0, deals: [{ row: 1 }] });
  });

  it("keeps the MetaTrader 4 fallback available for a report without a Deals section", () => {
    expect(buildMetaTrader5ReportPreview([rows(["Closed Transactions:"], ["Ticket", "Open Time", "Type"])])).toBeNull();
  });

  it("rejects ambiguous candidates with duplicate or missing columns or multiple Deals sections", () => {
    const badHeaders = [headings.filter((field) => field !== "Deal"), [...headings, "Deal"]];
    for (const headers of badHeaders) {
      expect(buildMetaTrader5ReportPreview([rows(["Deals"], headers)])).toEqual({ ok: false, reason: "structure" });
    }
    expect(buildMetaTrader5ReportPreview([rows(["Deals"], headings), rows(["Deals"], headings)])).toEqual({ ok: false, reason: "structure" });
  });

  it("rejects spanning cells in the header and counts spanning data cells", () => {
    const header = rows(headings)[0];
    const values = rows(fill)[0];
    expect(buildMetaTrader5ReportPreview([[...rows(["Deals"]), header.with(1, { text: "Deal", spans: true })]])).toEqual({ ok: false, reason: "structure" });
    expect(buildMetaTrader5ReportPreview([[...rows(["Deals"], headings), values.with(1, { text: longTicket, spans: true })]])).toMatchObject({ ok: true, irregularRows: 1, deals: [] });
  });

  it("fails without a partial result when a file exceeds row, column or cell limits", () => {
    expect(report(...Array.from({ length: CSV_IMPORT_LIMITS.maxRows + 1 }, () => fill))).toEqual({ ok: false, reason: "limit" });
    expect(report([...fill, ...Array<string>(CSV_IMPORT_LIMITS.maxColumns).fill("value")])).toEqual({ ok: false, reason: "limit" });
    expect(report(fill.with(2, "X".repeat(CSV_IMPORT_LIMITS.maxCellCharacters + 1)))).toEqual({ ok: false, reason: "limit" });
  });

  it("does not infer a currency from symbols or mixed account metadata", () => {
    expect(buildMetaTrader5ReportPreview([rows(["Account:", "100001 (USD)"], ["Account:", "100002 (EUR)"], ["Deals"], headings, fill)])).toMatchObject({ ok: true, currency: null });
    expect(buildMetaTrader5ReportPreview([rows(["Deals"], headings, fill)])).toMatchObject({ ok: true, currency: null });
  });

  it("decodes the same text from UTF-8 and from both UTF-16 BOM variants", () => {
    const input = "<td>Ausführung</td>";
    const units = [...input].map((character) => character.charCodeAt(0));
    const little = new Uint8Array([255, 254, ...units.flatMap((unit) => [unit & 255, unit >> 8])]);
    const big = new Uint8Array([254, 255, ...units.flatMap((unit) => [unit >> 8, unit & 255])]);
    for (const encoded of [new TextEncoder().encode(input), little, big]) {
      expect(decodeMetaTraderReport(new Uint8Array(encoded).buffer)).toBe(input);
    }
  });

  it.each(["de", "en"] as const)("renders a localized, read-only preview in %s", (locale) => {
    getLocale.mockReturnValue(locale);
    const result = report(fill, fill);
    if (!result) throw new Error("Expected the report to be recognized");
    const markup = renderToStaticMarkup(<MetaTrader5FilePreview report={result} name="TEST.html" onBack={() => undefined} />);

    expect(markup).toContain(locale === "de" ? "MetaTrader 5 · Ausführungsbericht" : "MetaTrader 5 · Execution report");
    expect(markup).toContain(locale === "de" ? "Mehrfach vorkommende Deal-IDs" : "Repeated deal IDs");
    expect(markup).toContain("1.08750");
    expect(markup).toContain("-1.20");
    expect(markup).not.toMatch(/Import starten|Start import|type="submit"|100001/);
  });
});
