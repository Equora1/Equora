import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TradingViewHistoryFilePreview } from "@/components/trades/tradingview-history-file-preview";
import type { JournalLocale } from "@/lib/i18n/journal";
import { parseCsvText } from "@/lib/utils/trade-import";
import { buildTradingViewHistoryPreview, isTradingViewHistoryFile } from "@/lib/utils/tradingview-history-preview";

const { getLocale } = vi.hoisted(() => ({ getLocale: vi.fn<() => JournalLocale>() }));
vi.mock("@/components/layout/journal-locale-provider", () => ({ useJournalLocale: getLocale }));

const headers = "Symbol,Side,Qty,Fill Price,Closing Time,Status,Order ID";
const first = "CME_MINI:MNQZ2026,Buy,2,20000.25,2026-11-27 14:30:00,Filled,TEST-001";
const second = "CME_MINI:MNQZ2026,Sell,1,20010.25,2026-11-27T14:35:00-05:00,Filled,TEST-002";
const cancelled = "CME_MINI:MNQZ2026,Sell,1,,2026-11-27 14:40:00,Cancelled,TEST-002";
const missingFill = "CME_MINI:MNQZ2026,Sell,1,,2026-11-27 14:41:00,Filled,TEST-003";
const partial = "CME_MINI:MNQZ2026,Buy,1,20003,2026-11-27 14:42:00,Partially Filled,TEST-004";
const csv = (...rows: string[]) => parseCsvText([headers, ...rows].join("\n"));

describe("TradingView Order History preview", () => {
  it("recognizes the History table, with or without status, and leaves other CSVs alone", () => {
    expect(isTradingViewHistoryFile(csv(first).headers)).toBe(true);
    expect(isTradingViewHistoryFile([" Symbol ", "side", "Qty", "FILL  PRICE", "Closing Time"])).toBe(true);
    expect(isTradingViewHistoryFile(["Symbol", "Side", "Qty", "Fill Price", "Date", "Status"])).toBe(false);
    expect(isTradingViewHistoryFile(["Datum und Uhrzeit", "Netto G&V USD", "Typ"])).toBe(false);
    expect(isTradingViewHistoryFile(["Trade number", "Instrument", "Market pos.", "Exit time"])).toBe(false);
  });

  it("keeps separate orders and all status rows, retaining source values and time zones", () => {
    const result = buildTradingViewHistoryPreview(csv(first, second, cancelled, missingFill, partial));
    expect(result).toMatchObject({
      ok: true, hasOrderId: true, repeatedIds: 1, counts: { filled: 2, review: 1, other: 2 },
      rows: [
        { symbol: "CME_MINI:MNQZ2026", side: "Buy", quantity: "2", price: "20000.25", closingTime: "2026-11-27 14:30:00", decision: "filled" },
        { orderId: "TEST-002", closingTime: "2026-11-27T14:35:00-05:00", decision: "filled" },
        { status: "Cancelled", orderId: "TEST-002", decision: "other" },
        { status: "Filled", price: "", decision: "review" },
        { status: "Partially Filled", decision: "other" },
      ],
    });
  });

  it("retains identical rows with and without an order ID", () => {
    expect(buildTradingViewHistoryPreview(csv(first, first))).toMatchObject({
      counts: { filled: 2 }, repeatedIds: 1, rows: [{ row: 1 }, { row: 2 }],
    });
    const row = first.split(",").slice(0, -1).join(",");
    const file = parseCsvText([headers.replace(",Order ID", ""), row, row].join("\n"));
    expect(buildTradingViewHistoryPreview(file)).toMatchObject({ hasOrderId: false, repeatedIds: 0, rows: [{ row: 1 }, { row: 2 }] });
  });

  it("previews an export with no status column without declaring any orders filled", () => {
    const file = parseCsvText(["Symbol;Side;Qty;Fill Price;Closing Time", "CME_MINI:MNQZ2026;Buy;1;20000.25;2026-11-27 14:30:00"].join("\n"));
    expect(buildTradingViewHistoryPreview(file)).toMatchObject({ ok: true, counts: { filled: 0, review: 1, other: 0 } });
  });

  it("never uses a limit price as an execution price", () => {
    const file = parseCsvText(headers.replace("Fill Price", "Limit Price"));
    expect(isTradingViewHistoryFile(file.headers)).toBe(false);
    expect(buildTradingViewHistoryPreview(file)).toEqual({ ok: false, invalid: ["fill price"] });
  });

  it.each(["Qty", "Fill Price", "Status", "Order ID"])("reports an ambiguous repeated %s column", (column) => {
    const file = parseCsvText(`${headers},${column}`);
    expect(buildTradingViewHistoryPreview(file)).toEqual({ ok: false, invalid: [column.toLowerCase()] });
  });

  it.each([
    ["", "20000.00", "2026-11-27 14:30:00"],
    ["0", "20000.00", "2026-11-27 14:30:00"],
    ["-1", "20000.00", "2026-11-27 14:30:00"],
    ["1", "1e4", "2026-11-27 14:30:00"],
    ["1", "20000.00", "—"],
    ["1", "20000.00", "pending"],
    ["1", "20000.00", "2026-02-29 14:30:00"],
  ])("flags malformed filled order data (%s, %s, %s)", (quantity, price, time) => {
    const row = ["CME_MINI:MNQZ2026", "Sell", quantity, price, time, "Filled", "TEST-001"].join(",");
    expect(buildTradingViewHistoryPreview(csv(row))).toMatchObject({ counts: { filled: 0, review: 1, other: 0 } });
  });

  it("preserves negative prices as source data", () => {
    expect(buildTradingViewHistoryPreview(csv("NYMEX:CLK2020,Buy,1,-5.01,2026-11-27 14:30:00,Filled,T1")))
      .toMatchObject({ counts: { filled: 1 }, rows: [{ price: "-5.01" }] });
  });

  it.each([
    ["de", "Order-Historie", "Ausführungszeilen", "Mehrfach vorkommende Order-IDs"],
    ["en", "Order history", "filled order rows", "Repeated order IDs"],
  ] as const)("renders a read-only %s preview", (locale, title, count, repeats) => {
    getLocale.mockReturnValue(locale);
    const markup = renderToStaticMarkup(<TradingViewHistoryFilePreview file={csv(first, second, cancelled, missingFill)} name="TEST-Order-History.csv" onBack={() => {}} />);
    expect(markup).toContain(title);
    expect(markup).toContain(count);
    expect(markup).toContain(repeats);
    expect(markup).toContain("2026-11-27T14:35:00-05:00");
    expect(markup).toContain("Cancelled");
    expect(markup).not.toMatch(/Netto gesamt|Total net|type="submit"/);
  });
});
