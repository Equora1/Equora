"use client";

import { useState } from "react";
import { useJournalLocale } from "@/components/layout/journal-locale-provider";
import { journalText } from "@/lib/i18n/journal";
import type { MetaTrader5ReportPreview } from "@/lib/utils/metatrader5-report-preview";

const pageSize = 20;
const buttonClass = "rounded-full border border-white/15 px-4 py-2 text-sm text-white/85 hover:border-orange-300/50 disabled:opacity-40";

export function MetaTrader5FilePreview({ report, name, onBack }: {
  report: MetaTrader5ReportPreview;
  name: string;
  onBack: () => void;
}) {
  const locale = useJournalLocale();
  const text = journalText(locale);
  const [page, setPage] = useState(0);
  const pages = report.ok ? Math.ceil(report.deals.length / pageSize) : 0;
  const statusLabels = {
    execution: text("Ausführung", "Execution"),
    account: text("Kontobuchung", "Account entry"),
    review: text("Prüfen", "Review"),
  };
  const columns = [
    ["symbol", text("Symbol", "Symbol")], ["type", text("Art", "Type")],
    ["direction", text("Ein-/Ausstieg", "Entry/exit")], ["volume", text("Menge", "Quantity")],
    ["price", text("Preis", "Price")], ["time", text("Brokerzeit laut Bericht", "Broker time as reported")],
    ["deal", text("Deal-ID", "Deal ID")], ["order", text("Order-ID", "Order ID")],
    ["commission", text("Provision", "Commission")], ["fee", text("Gebühr", "Fee")],
    ["swap", text("Swap", "Swap")], ["profit", text("Ergebnis laut Bericht", "Reported profit/loss")],
  ] as const;

  return (
    <section lang={locale} className="space-y-4 rounded-[28px] border border-white/10 bg-black/25 p-4 sm:p-6" aria-labelledby="metatrader5-report-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="metatrader5-report-heading" className="text-xl font-semibold text-white">
            {text("MetaTrader 5 · Ausführungsbericht", "MetaTrader 5 · Execution report")}
          </h2>
          <p className="mt-1 break-all text-sm text-white/65">{name}</p>
        </div>
        <button type="button" onClick={onBack} className={buttonClass}>{text("Andere Datei wählen", "Choose another file")}</button>
      </div>
      <p className="text-sm text-white/70">
        {text("Vorschau einzelner Deal-Zeilen. Brokerzeit, Preise und Beträge sind direkt aus dem Bericht übernommen.", "Preview of individual deal rows. Broker time, prices and amounts come directly from the report.")}
      </p>
      {!report.ok ? (
        <p role="alert" className="text-sm text-orange-100">
          {report.reason === "limit"
            ? text("Der Bericht überschreitet die Vorschaugrenzen. Wähle beim Export einen kürzeren Zeitraum.", "The report exceeds the preview limits. Export a shorter date range.")
            : text("Die Spalten im Abschnitt „Deals“ sind nicht eindeutig. Wähle den englischen HTML-Kontohistorienbericht.", "The columns in the Deals section are ambiguous. Choose the English HTML account history report.")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-2 border-y border-white/10 py-3 text-sm text-white/85">
            <span>{text("Ausführungszeilen", "Execution rows")} · {report.counts.execution}</span>
            <span>{text("Kontobuchungen", "Account entries")} · {report.counts.account}</span>
            <span>{text("Zu prüfen", "To review")} · {report.counts.review}</span>
            <span>{text("Kontowährung laut Bericht", "Reported account currency")} · {report.currency ?? text("Wert nicht verfügbar", "Unavailable")}</span>
          </div>
          {report.repeatedIds > 0 ? (
            <p className="text-sm text-orange-100">{text("Mehrfach vorkommende Deal-IDs", "Repeated deal IDs")} · {report.repeatedIds}. {text("Alle zugehörigen Zeilen bleiben sichtbar.", "All matching rows are shown.")}</p>
          ) : null}
          {report.irregularRows > 0 ? (
            <p className="text-sm text-orange-100">{text("Zeilen mit abweichender Tabellenstruktur", "Rows with an unexpected table structure")} · {report.irregularRows}</p>
          ) : null}
          {report.deals.length === 0 ? (
            <p className="text-sm text-white/70">{text("Kein Deal zur Vorschau verfügbar.", "No deals available to preview.")}</p>
          ) : (
            <div className="max-w-full overflow-x-auto rounded-xl border border-white/10" role="region" aria-label={text("MetaTrader-5-Deal-Zeilen", "MetaTrader 5 deal rows")} tabIndex={0}>
              <table className="w-full whitespace-nowrap text-left text-sm">
                <thead className="bg-white/[0.04] text-white/70">
                  <tr>
                    {columns.map(([field, label]) => <th scope="col" key={field} className="px-3 py-2.5 font-medium">{label}</th>)}
                    <th scope="col" className="px-3 py-2.5 font-medium">{text("Status", "Status")}</th>
                  </tr>
                </thead>
                <tbody className="text-white/85">
                  {report.deals.slice(page * pageSize, (page + 1) * pageSize).map((deal) => (
                    <tr key={deal.row} className="border-t border-white/10">
                      {columns.map(([field]) => (
                        <td key={field} className="max-w-64 truncate px-3 py-2.5" title={deal.values[field] || undefined}>{deal.values[field] || "—"}</td>
                      ))}
                      <td className="px-3 py-2.5">{statusLabels[deal.status]}{deal.repeatedId ? ` · ${text("Deal-ID prüfen", "Review deal ID")}` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
