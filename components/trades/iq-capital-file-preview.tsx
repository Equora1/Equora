"use client";

import { useMemo, useState } from "react";
import type { IqCapitalImportTarget } from "@/app/actions/trade-import";
import { IqCapitalFileSave } from "@/components/trades/iq-capital-file-save";
import { useJournalLocale } from "@/components/layout/journal-locale-provider";
import { journalNumberLocale, journalText } from "@/lib/i18n/journal";
import type { ParsedCsvData } from "@/lib/utils/trade-import";
import { DEFAULT_TRADE_TIMEZONE } from "@/lib/utils/trade-time";
import {
  buildIqCapitalTradePreview,
  iqCapitalExportTimeZones,
  type IqCapitalExportTimeZone,
  type IqCapitalReportKind,
} from "@/lib/utils/iq-capital-report-preview";

const pageSize = 20;
const buttonClass = "rounded-full border border-white/15 px-4 py-2 text-sm text-white/85 hover:border-orange-300/50 disabled:opacity-40";

const zoneLabels: Record<IqCapitalExportTimeZone, string> = {
  "Europe/Berlin": "Berlin",
  "Europe/London": "London",
  "America/Chicago": "Chicago",
  "America/New_York": "New York",
  UTC: "UTC",
};

export function IqCapitalLastImport({ target }: { target: IqCapitalImportTarget }) {
  const locale = useJournalLocale();
  const text = journalText(locale);
  const lastImport = target.lastImport;
  const dateLocale = journalNumberLocale[locale];
  const importedAt = lastImport && new Intl.DateTimeFormat(dateLocale, {
    timeZone: DEFAULT_TRADE_TIMEZONE, dateStyle: "medium", timeStyle: "short",
  }).format(new Date(lastImport.importedAt));
  const period = lastImport?.period;
  const dates = period && new Intl.DateTimeFormat(dateLocale, { timeZone: "UTC", dateStyle: "medium" });
  const start = dates && dates.format(new Date(period.start + "T00:00:00Z"));
  const end = dates && dates.format(new Date(period.end + "T00:00:00Z"));

  return (
    <div className="rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white/75">
      <p className="font-medium text-white">{text("Letzter IQ-Capital-Import", "Last IQ Capital import")}</p>
      <p className="mt-1 break-words">{target.displayLabel} · {target.accountCurrency}</p>
      {lastImport ? (
        <p className="mt-1">
          {period ? (
            <>{text("Trade-Zeitraum", "Trade period")}: {start}{start !== end ? " – " + end : ""} ({zoneLabels[period.timeZone]})</>
          ) : text("Trade-Zeitraum nicht verfügbar", "Trade period unavailable")}
          <span className="block text-white/60">{text("Importiert", "Imported")}: {importedAt} ({zoneLabels[DEFAULT_TRADE_TIMEZONE]})</span>
        </p>
      ) : <p className="mt-1">{text("Noch kein Import", "No imports yet")}</p>}
    </div>
  );
}

export function IqCapitalFilePreview({ file, kind, name, target, onBack, onSaved }: {
  file: ParsedCsvData;
  kind: IqCapitalReportKind;
  name: string;
  target: IqCapitalImportTarget | null;
  onBack: () => void;
  onSaved: () => void;
}) {
  const locale = useJournalLocale();
  const text = journalText(locale);
  const [selectedZone, setSelectedZone] = useState<IqCapitalExportTimeZone | "" | null>(null);
  const zone = selectedZone ?? target?.exportTimeZone ?? "";
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(0);
  const preview = useMemo(() => kind === "trades" ? buildIqCapitalTradePreview(file, zone || undefined) : null, [file, kind, zone]);
  const pages = preview?.ok ? Math.ceil(preview.rows.length / pageSize) : 0;
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(journalNumberLocale[locale], {
    timeZone: DEFAULT_TRADE_TIMEZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }), [locale]);
  const headings = {
    trades: text("IQ Capital · Tradebericht", "IQ Capital · Trades report"),
    fills: text("IQ Capital · Ausführungsbericht", "IQ Capital · Fills report"),
    mixed: text("IQ Capital · Dateiformat prüfen", "IQ Capital · Check file format"),
  };
  const headers = [
    text("Kontrakt", "Contract"), text("Richtung", "Side"), text("Menge", "Quantity"),
    text("Einstieg", "Entry"), text("Ausstieg", "Exit"), text("Netto-P&L", "Net P&L"), text("Gebühren", "Fees"),
  ];
  const issues = {
    provider: text("Nur Tradovate unterstützt", "Only Tradovate supported"),
    values: text("Trade-Daten prüfen", "Check trade data"),
    amounts: text("P&L oder Gebühren prüfen", "Check P&L or fees"),
    times: text("Uhrzeiten prüfen", "Check times"),
    duplicate: text("Trade-ID mehrfach im Konto", "Repeated trade ID in account"),
  };
  const number = (value: string | null) => value === null ? "—" : locale === "de" ? value.replace(".", ",") : value;
  const time = (wall: string, instant: string | null) => instant ? dateFormat.format(Date.parse(instant)) : wall || "—";

  return (
    <section lang={locale} className="space-y-4 rounded-[28px] border border-white/10 bg-black/25 p-4 sm:p-6" aria-labelledby="iq-capital-report-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="iq-capital-report-heading" className="text-xl font-semibold text-white">{headings[kind]}</h2>
          <p className="mt-1 break-all text-sm text-white/65">{name}</p>
        </div>
        <button type="button" onClick={onBack} disabled={saving} className={buttonClass}>{text("Andere Datei wählen", "Choose another file")}</button>
      </div>
      {kind === "fills" ? (
        <p className="text-sm text-white/75">
          {text("Dieser Bericht enthält einzelne Ausführungen. Für die Trade-Vorschau wähle bei IQ Capital den Export „Trades“.", "This report contains individual fills. For the trade preview, choose the Trades export in IQ Capital.")}
        </p>
      ) : null}
      {kind === "mixed" ? (
        <p role="alert" className="text-sm text-orange-100">
          {text("Die Datei enthält Spalten aus beiden Berichten. Wähle den unveränderten IQ-Capital-Tradebericht.", "The file contains columns from both reports. Select the unmodified IQ Capital Trades export.")}
        </p>
      ) : null}
      {preview && !preview.ok ? (
        <p role="alert" className="text-sm text-orange-100">
          {text("Fehlende oder doppelte Spalten", "Missing or duplicate columns")} · {preview.invalid.join(", ")}
        </p>
      ) : null}
      {preview?.ok && !preview.rows.length ? (
        <p className="text-sm text-white/75">{text("Der Bericht enthält keine Trades.", "The report has no trades.")}</p>
      ) : null}
      {preview?.ok && preview.rows.length > 0 ? (
        <>
          {target ? <IqCapitalLastImport target={target} /> : null}
          <p className="text-sm text-white/75">
            {!target ? text("Nur Vorschau. ", "Preview only. ") : null}
            {text("Netto-P&L und Gebühren stammen aus der Datei. Die Währung ist im Export nicht angegeben.", "Net P&L and fees come from the file. The export does not specify a currency.")}
          </p>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <label className="grid gap-1 text-sm text-white/85">
              {text("Export-Zeitzone", "Export time zone")}
              <select value={zone} disabled={saving} onChange={(event) => setSelectedZone(event.target.value as IqCapitalExportTimeZone | "")} className="rounded-xl border border-white/15 bg-[#1b1714] px-3 py-2 text-sm text-white">
                <option value="">{text("Bitte wählen", "Please choose")}</option>
                {iqCapitalExportTimeZones.map((item) => <option key={item} value={item}>{zoneLabels[item]}</option>)}
              </select>
            </label>
            <p className="pb-2 text-sm text-white/70">
              {zone
                ? text("Eindeutige Zeiten werden in Berliner Zeit angezeigt.", "Unambiguous times are displayed in Berlin time.")
                : text("Die Zeiten werden wie in der Datei angezeigt.", "Times are displayed as written in the file.")}
            </p>
          </div>
          {preview.multipleAccounts ? (
            <p className="text-sm text-orange-100">{text("Die Datei enthält Trades aus mehreren Konten.", "The file contains trades from multiple accounts.")}</p>
          ) : null}
          <div className="max-w-full overflow-x-auto rounded-xl border border-white/10" role="region" aria-label={text("IQ-Capital-Trades", "IQ Capital trades")} tabIndex={0}>
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-white/[0.04] text-white/70">
                <tr>{headers.map((heading) => <th key={heading} scope="col" className="px-3 py-2.5 font-medium">{heading}</th>)}</tr>
              </thead>
              <tbody className="text-white/85">
                {preview.rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => (
                  <tr key={row.row} className="border-t border-white/10">
                    <td className="max-w-64 px-3 py-2.5">
                      <span className="block truncate" title={row.contract}>{row.contract || "—"}</span>
                      {row.issues.map((issue) => <span key={issue} className="block text-xs text-orange-100">{issues[issue]}</span>)}
                    </td>
                    <td className="px-3 py-2.5">{row.side === "long" ? "Long" : row.side === "short" ? "Short" : "—"}</td>
                    <td className="px-3 py-2.5">{row.quantity ?? "—"}</td>
                    {[{ price: row.entryPrice, wall: row.entryTime, instant: row.entryUtc }, { price: row.exitPrice, wall: row.exitTime, instant: row.exitUtc }].map((execution, index) => (
                      <td key={headers[index + 3]} className="max-w-64 truncate px-3 py-2.5">
                        <span title={number(execution.price)}>{number(execution.price)}</span>
                        <span className="block truncate text-xs text-white/65" title={execution.wall}>{time(execution.wall, execution.instant)}</span>
                      </td>
                    ))}
                    <td className="max-w-40 truncate px-3 py-2.5" title={number(row.netPnl)}>{number(row.netPnl)}</td>
                    <td className="max-w-40 truncate px-3 py-2.5" title={number(row.commissions)}>{number(row.commissions)}</td>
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
          {target ? (
            <IqCapitalFileSave
              file={file} name={name} zone={zone} target={target} onPendingChange={setSaving} onSaved={onSaved}
              validRows={!preview.multipleAccounts && preview.rows.every((row) => !row.issues.length)}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
