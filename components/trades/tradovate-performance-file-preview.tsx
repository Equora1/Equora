"use client";

import { useMemo, useState } from "react";
import { useJournalLocale } from "@/components/layout/journal-locale-provider";
import { journalText } from "@/lib/i18n/journal";
import type { ParsedCsvData } from "@/lib/utils/trade-import";
import { buildTradovatePerformancePreview } from "@/lib/utils/tradovate-performance-preview";

const pageSize = 20;
const buttonClass = "rounded-full border border-white/15 px-4 py-2 text-sm text-white/85 hover:border-orange-300/50 disabled:opacity-40";

export function TradovatePerformanceFilePreview({ file, name, onBack }: {
  file: ParsedCsvData;
  name: string;
  onBack: () => void;
}) {
  const locale = useJournalLocale();
  const text = journalText(locale);
  const preview = useMemo(() => buildTradovatePerformancePreview(file), [file]);
  const [page, setPage] = useState(0);
  const pages = preview.ok ? Math.ceil(preview.rows.length / pageSize) : 0;
  const headers = [
    text("Kontrakt", "Contract"), text("Richtung", "Side"), text("Menge", "Quantity"),
    text("Kauf", "Buy"), text("Verkauf", "Sell"), text("P&L laut Datei", "Reported P&L"),
  ];
  const issues = {
    values: text("Werte prüfen", "Check values"),
    times: text("Zeiten prüfen", "Check times"),
    duplicate: text("Ausführungspaar mehrfach", "Repeated fill pair"),
  };

  return (
    <section lang={locale} className="space-y-4 rounded-[28px] border border-white/10 bg-black/25 p-4 sm:p-6" aria-labelledby="tradovate-performance-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="tradovate-performance-heading" className="text-xl font-semibold text-white">
            {text("Tradovate · Performancebericht", "Tradovate · Performance report")}
          </h2>
          <p className="mt-1 break-all text-sm text-white/65">{name}</p>
        </div>
        <button type="button" onClick={onBack} className={buttonClass}>{text("Andere Datei wählen", "Choose another file")}</button>
      </div>
      <p className="text-sm text-white/70">
        {text("Nur Vorschau. Teilabschlüsse erscheinen als eigene Zeilen. Gebühren und Nettoergebnis werden hier nicht berechnet.", "Preview only. Partial exits can appear on separate rows. Fees and net results are not calculated here.")}
      </p>
      {!preview.ok ? (
        <p role="alert" className="text-sm text-orange-100">
          {text("Fehlende oder doppelte Spalten", "Missing or duplicate columns")} · {preview.invalid.join(", ")}
        </p>
      ) : preview.rows.length === 0 ? (
        <p className="text-sm text-white/70">{text("Der Bericht enthält keine Ausführungspaare.", "The report has no fill pairs.")}</p>
      ) : (
        <>
          {preview.rows.some((row) => row.provisional) ? (
            <p className="text-sm text-white/70">{text("Ohne Zeitzone zeigt die Richtung nur die Reihenfolge der Uhrzeiten in der Datei.", "Without a time zone, the side reflects only the order of the times in the file.")}</p>
          ) : null}
          <div className="max-w-full overflow-x-auto rounded-xl border border-white/10" role="region" aria-label={text("Tradovate-Ausführungspaare", "Tradovate fill pairs")} tabIndex={0}>
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-white/[0.04] text-white/70">
                <tr>{headers.map((header) => <th scope="col" key={header} className="px-3 py-2.5 font-medium">{header}</th>)}</tr>
              </thead>
              <tbody className="text-white/85">
                {preview.rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => (
                  <tr key={row.index} className="border-t border-white/10">
                    <td className="max-w-56 truncate px-3 py-2.5" title={row.symbol}>{row.symbol || "—"}</td>
                    <td className="px-3 py-2.5">
                      <span>{row.direction === "long" ? "Long" : row.direction === "short" ? "Short" : "—"}</span>
                      {row.issue ? <span className="block text-xs text-orange-100">{issues[row.issue]}</span> : null}
                    </td>
                    <td className="max-w-40 truncate px-3 py-2.5" title={row.qty}>{row.qty || "—"}</td>
                    {[{ price: row.buyPrice, time: row.buyTime }, { price: row.sellPrice, time: row.sellTime }].map((fill, index) => (
                      <td key={headers[3 + index]} className="max-w-64 truncate px-3 py-2.5">
                        <span title={fill.price}>{fill.price || "—"}</span>
                        <span className="block truncate text-xs text-white/65" title={fill.time}>{fill.time || "—"}</span>
                      </td>
                    ))}
                    <td className="max-w-40 truncate px-3 py-2.5" title={row.pnl}>{row.pnl || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 ? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
              <button type="button" className={buttonClass} disabled={page === 0} onClick={() => setPage(page - 1)}>{text("Zurück", "Previous")}</button>
              <span aria-live="polite">{page + 1} / {pages}</span>
              <button type="button" className={buttonClass} disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>{text("Weiter", "Next")}</button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
