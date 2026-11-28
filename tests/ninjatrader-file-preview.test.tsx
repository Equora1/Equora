import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NinjaTraderFilePreview } from "@/components/trades/ninjatrader-file-preview";
import { parseCsvText } from "@/lib/utils/trade-import";
import type { JournalLocale } from "@/lib/i18n/journal";

const { getLocale } = vi.hoisted(() => ({ getLocale: vi.fn<() => JournalLocale>() }));
vi.mock("@/components/layout/journal-locale-provider", () => ({ useJournalLocale: getLocale }));

const headers = "Trade number,Instrument,Account,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Profit,Commission,Clearing Fee,Exchange Fee,IP Fee,NFA Fee";
const row = "1,MNQ 12-26,TEST,Long,1,20000.00,20005.00,2026-11-28T14:30:00Z,2026-11-28T14:50:00Z,$8.20,$1.00,$0.20,$0.50,$0.06,$0.04";
const fileName = "NinjaTrader-8-TEST-Trades.csv";

describe("NinjaTrader preview UI", () => {
  it.each([
    ["de", "Trade-Vorschau", "USD-Anzeige bestätigen", "Andere Datei wählen", "identische Wiederholungen ausgeblendet"],
    ["en", "Trade preview", "Confirm USD display", "Choose another file", "identical repeats hidden"],
  ] as const)("keeps the %s preview read-only and withholds P&L until USD is confirmed", (locale, title, issue, back, duplicates) => {
    getLocale.mockReturnValue(locale);
    const file = parseCsvText([headers, row, row].join("\n"));
    const markup = renderToStaticMarkup(<NinjaTraderFilePreview file={file} name={fileName} onBack={() => {}} />);
    expect(markup).toContain(title);
    expect(markup).toContain(issue);
    expect(markup).toContain(back);
    expect(markup).toContain(duplicates);
    expect(markup).toContain("MNQ 12-26");
    expect(markup).toContain("14:50:00");
    expect(markup).not.toMatch(/8[.,]20|Netto gesamt|Total net|type="submit"/);
  });

  it("explains missing columns when a recognized file cannot be checked", () => {
    getLocale.mockReturnValue("de");
    const file = parseCsvText(headers.replace(",Profit", ""));
    const markup = renderToStaticMarkup(<NinjaTraderFilePreview file={file} name={fileName} onBack={() => {}} />);
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("profit");
    expect(markup).not.toContain("<table");
  });
});
