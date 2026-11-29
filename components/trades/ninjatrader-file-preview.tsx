"use client";

import { useMemo, useState } from "react";
import { useJournalLocale } from "@/components/layout/journal-locale-provider";
import { journalNumberLocale, journalText } from "@/lib/i18n/journal";
import { buildNinjaTraderTradePreview, type NinjaTraderFormat } from "@/lib/utils/ninjatrader-trade-preview";
import type { ParsedCsvData } from "@/lib/utils/trade-import";

const pageSize = 20;
const controlClass = "mt-1.5 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white";
const buttonClass = "rounded-full border border-white/15 px-4 py-2 text-sm text-white/85 hover:border-orange-300/50 disabled:opacity-40";

export function NinjaTraderFilePreview({ file, name, onBack, onMapColumns }: {
  file: ParsedCsvData;
  name: string;
  onBack: () => void;
  onMapColumns?: () => void;
}) {
  const locale = useJournalLocale();
  const text = journalText(locale);
  const [format, setFormat] = useState<NinjaTraderFormat>("en-US");
  const [offset, setOffset] = useState("");
  const [usdConfirmed, setUsdConfirmed] = useState(false);
  const [page, setPage] = useState(0);
  const preview = useMemo(() => buildNinjaTraderTradePreview(file, { format, offset, usdConfirmed }), [file, format, offset, usdConfirmed]);
  const price = new Intl.NumberFormat(journalNumberLocale[locale], { maximumFractionDigits: 4 });
  const money = new Intl.NumberFormat(journalNumberLocale[locale], { style: "currency", currency: "USD", currencyDisplay: "code" });
  const time = new Intl.DateTimeFormat(journalNumberLocale[locale], {
    dateStyle: "short", timeStyle: "medium", timeZone: "UTC", hourCycle: "h23",
  });
  const formatMoney = (cents: number | null) => cents === null ? "—" : money.format(cents / 100);
  const formatPrice = (value: number | null) => value === null ? "—" : price.format(value);
  const formatTime = (value: string | null) => value === null ? "—" : time.format(new Date(value));
  const issues = {
    row: text("Unvollständige Angaben", "Missing or invalid values"),
    time: text("Zeitangaben prüfen", "Check entry and exit times"),
    offset: text("UTC-Offset prüfen", "Check the UTC offset"),
    currency: text("USD-Anzeige bestätigen", "Confirm USD display"),
    contract: text("Kontraktwert nicht bestätigt", "Contract value not verified"),
    tick: text("Preis liegt außerhalb des Tickrasters", "Price is off the tick grid"),
    fees: text("Kostenangaben fehlen oder sind ungültig", "Missing or invalid costs"),
    pnl: text("Dateiergebnis weicht vom berechneten Wert ab", "Reported and calculated P&L differ"),
    conflict: text("Widersprüchliche Zeilen zur selben Trade-Nummer", "Conflicting rows for the same trade number"),
  };
  const rowCount = preview.ok ? preview.rows.length : 0;
  const pageCount = Math.max(1, Math.ceil(rowCount / pageSize));
  const headers = [
    text("Trade", "Trade"), text("Konto", "Account"), text("Kontrakt", "Contract"), text("Richtung", "Side"),
    text("Menge", "Quantity"), text("Einstieg", "Entry"), text("Ausstieg", "Exit"),
    text("Einstieg (UTC)", "Entry (UTC)"), text("Ausstieg (UTC)", "Exit (UTC)"),
    text("P&L laut Datei", "Reported P&L"), text("Kosten", "Costs"), text("Netto geprüft", "Net verified"),
    text("Abgleich", "Check"),
  ];

  return (
    <section lang={locale} className="space-y-5 rounded-[28px] border border-white/10 bg-black/25 p-4 sm:p-6" aria-labelledby="ninjatrader-file-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ninjatrader-file-heading" className="text-xl font-semibold text-white">
            {text("NinjaTrader 8 · Trade-Vorschau", "NinjaTrader 8 · Trade preview")}
          </h2>
          <p className="mt-1 break-all text-sm text-white/65">{name}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onMapColumns ? (
            <button type="button" onClick={onMapColumns} className={buttonClass}>{text("Spalten selbst zuordnen", "Map columns manually")}</button>
          ) : null}
          <button type="button" onClick={onBack} className={buttonClass}>{text("Andere Datei wählen", "Choose another file")}</button>
        </div>
      </div>
      <p className="text-sm text-white/70">
        {text("Die Datei wird lokal geprüft. Teilabschlüsse bleiben wie im NinjaTrader-Bericht einzeln sichtbar.", "The file is checked locally. Partial closes stay on separate rows as in NinjaTrader.")}
      </p>
      {!preview.ok ? (
        <p role="alert" className="text-sm text-orange-100">
          {text("Diese Spalten fehlen oder sind doppelt vorhanden", "Missing or duplicate columns")} · {preview.missing.join(", ")}
        </p>
      ) : (
        <>
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm text-white/80">
              {text("Datums- und Zahlenformat der Datei", "Date and number format in the file")}
              <select className={controlClass} value={format} onChange={(event) => setFormat(event.target.value === "de-DE" ? "de-DE" : "en-US")}>
                <option value="en-US">{text("US-Englisch", "US English")} · 11/28/2026 · 1,250.50</option>
                <option value="de-DE">{text("Deutsch", "German")} · 28.11.2026 · 1.250,50</option>
              </select>
            </label>
            <label className="min-w-0 text-sm text-white/80">
              {text("UTC-Offset im Export", "UTC offset in the export")}
              <input className={controlClass} value={offset} onChange={(event) => setOffset(event.target.value)} placeholder="+01:00" maxLength={6} autoComplete="off" />
              <span className="mt-1 block text-xs leading-5 text-white/60">
                {text("Nur bei Zeiten ohne Offset. Wenn sich der Offset im Zeitraum geändert hat, prüfe die Zeiträume in getrennten Dateien.", "For times without an offset. If the offset changed during the selected period, check separate files.")}
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-white/85 sm:col-span-2">
              <input type="checkbox" checked={usdConfirmed} onChange={(event) => setUsdConfirmed(event.target.checked)} className="mt-1 accent-orange-300" />
              {text("In NinjaTrader war die Ergebnisanzeige auf „Currency“ (USD) eingestellt.", "NinjaTrader showed results in Currency (USD).")}
            </label>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 border-y border-white/10 py-3 text-sm text-white/85" aria-live="polite">
            <span>{preview.checkedCount} / {rowCount} {text("Zeilen abgeglichen", "rows verified")}</span>
            {preview.duplicates > 0 ? <span>{preview.duplicates} {text("identische Wiederholungen ausgeblendet", "identical repeats hidden")}</span> : null}
            {preview.totalCents !== null ? <strong>{text("Netto gesamt", "Total net")} · {formatMoney(preview.totalCents)}</strong> : null}
          </div>
          {rowCount === 0 ? (
            <p className="text-sm text-white/70">{text("Der Export enthält keine Trade-Zeilen.", "The export has no trade rows.")}</p>
          ) : (
            <>
              <div className="max-w-full overflow-x-auto rounded-xl border border-white/10" role="region" aria-label={text("NinjaTrader Trades", "NinjaTrader trades")} tabIndex={0}>
                <table className="w-full text-left text-sm whitespace-nowrap">
                  <thead className="bg-white/[0.04] text-white/70">
                    <tr>{headers.map((header) => <th key={header} scope="col" className="px-3 py-2.5 font-medium">{header}</th>)}</tr>
                  </thead>
                  <tbody className="text-white/85">
                    {preview.rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => {
                      const direction = row.direction === "long" ? "Long" : row.direction === "short" ? "Short" : "—";
                      const values = [
                        row.tradeNumber || `#${row.index}`, row.account || "—", row.instrument || "—", direction,
                        row.quantity ?? "—", formatPrice(row.entry), formatPrice(row.exit), formatTime(row.openedAt),
                        formatTime(row.closedAt), formatMoney(row.reportedCents), formatMoney(row.feeCents), formatMoney(row.netCents),
                        row.issue ? issues[row.issue] : text("Geprüft", "Verified"),
                      ];
                      return (
                        <tr key={row.index} className={row.issue ? "border-t border-white/10 bg-orange-400/[0.04]" : "border-t border-white/10"}>
                          {values.map((value, index) => <td key={headers[index]} className="max-w-64 truncate px-3 py-2.5" title={String(value)}>{value}</td>)}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {pageCount > 1 ? (
                <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
                  <button type="button" className={buttonClass} disabled={page === 0} onClick={() => setPage(page - 1)}>{text("Zurück", "Previous")}</button>
                  <span aria-live="polite">{page + 1} / {pageCount}</span>
                  <button type="button" className={buttonClass} disabled={page + 1 === pageCount} onClick={() => setPage(page + 1)}>{text("Weiter", "Next")}</button>
                </div>
              ) : null}
            </>
          )}
        </>
      )}
    </section>
  );
}
