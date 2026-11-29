"use client";

import { useMemo, useState } from "react";
import { useJournalLocale } from "@/components/layout/journal-locale-provider";
import { journalText } from "@/lib/i18n/journal";
import type { ParsedCsvData } from "@/lib/utils/trade-import";
import { buildTradingViewHistoryPreview } from "@/lib/utils/tradingview-history-preview";

const pageSize = 20;
const buttonClass = "rounded-full border border-white/15 px-4 py-2 text-sm text-white/85 hover:border-orange-300/50 disabled:opacity-40";

export function TradingViewHistoryFilePreview({ file, name, onBack, onMapColumns }: {
  file: ParsedCsvData;
  name: string;
  onBack: () => void;
  onMapColumns?: () => void;
}) {
  const locale = useJournalLocale();
  const text = journalText(locale);
  const preview = useMemo(() => buildTradingViewHistoryPreview(file), [file]);
  const [page, setPage] = useState(0);
  const pages = preview.ok ? Math.ceil(preview.rows.length / pageSize) : 0;
  const headers = [
    text("Symbol", "Symbol"), text("Seite", "Side"), text("Menge laut Datei", "Reported quantity"),
    text("Ausführungspreis", "Fill price"), text("Schließungszeit laut Datei", "Reported closing time"),
    text("Status", "Status"),
  ];
  if (preview.ok && preview.hasOrderId) headers.push(text("Order-ID", "Order ID"));
  const decisions = {
    filled: text("Ausgeführt", "Filled"),
    review: text("Prüfen", "Review"),
    other: text("Weiterer Status", "Other status"),
  };

  return (
    <section lang={locale} className="space-y-4 rounded-[28px] border border-white/10 bg-black/25 p-4 sm:p-6" aria-labelledby="tradingview-history-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="tradingview-history-heading" className="text-xl font-semibold text-white">
            {text("TradingView · Order-Historie", "TradingView · Order history")}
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
        {text("Die Vorschau zeigt die Order-Zeilen aus der Datei. Zeit und Mengen bleiben im Exportformat. Ein- und Ausstiege werden hier nicht zu Trades verbunden.", "This preview shows the order rows in the file. Times and quantities keep the source format. Entries and exits are not matched into trades.")}
      </p>
      {!preview.ok ? (
        <p role="alert" className="text-sm text-orange-100">
          {text("Fehlende oder doppelte Spalten", "Missing or duplicate columns")} · {preview.invalid.join(", ")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-2 border-y border-white/10 py-3 text-sm text-white/85">
            <span>{preview.counts.filled} {text("Ausführungszeilen", "filled order rows")}</span>
            <span>{preview.counts.review} {text("zu prüfen", "to review")}</span>
            <span>{preview.counts.other} {text("weitere Status", "other statuses")}</span>
          </div>
          {preview.repeatedIds > 0 ? (
            <p className="text-sm text-orange-100">
              {text("Mehrfach vorkommende Order-IDs", "Repeated order IDs")} · {preview.repeatedIds}. {text("Alle Zeilen bleiben sichtbar.", "All rows remain visible.")}
            </p>
          ) : null}
          {preview.rows.length === 0 ? (
            <p className="text-sm text-white/70">{text("Der Export enthält keine Order-Zeilen.", "The export has no order rows.")}</p>
          ) : (
            <div className="max-w-full overflow-x-auto rounded-xl border border-white/10" role="region" aria-label={text("TradingView-Orders", "TradingView orders")} tabIndex={0}>
              <table className="w-full whitespace-nowrap text-left text-sm">
                <thead className="bg-white/[0.04] text-white/70">
                  <tr>{headers.map((header) => <th scope="col" key={header} className="px-3 py-2.5 font-medium">{header}</th>)}</tr>
                </thead>
                <tbody className="text-white/85">
                  {preview.rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => {
                    const status = row.decision === "filled" ? decisions.filled : [row.status, decisions[row.decision]].filter(Boolean).join(" · ");
                    const values = [row.symbol, row.side, row.quantity, row.price, row.closingTime, status];
                    if (preview.hasOrderId) values.push(row.orderId);
                    return (
                      <tr key={row.row} className="border-t border-white/10">
                        {values.map((value, index) => <td key={headers[index]} className="max-w-64 truncate px-3 py-2.5" title={value || undefined}>{value || "—"}</td>)}
                      </tr>
                    );
                  })}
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
