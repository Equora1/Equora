"use client";

import { useRef, useState } from "react";
import { importTradeCsvEntries, type IqCapitalImportTarget } from "@/app/actions/trade-import";
import { useJournalLocale } from "@/components/layout/journal-locale-provider";
import { journalText } from "@/lib/i18n/journal";
import { BROKER_FILE_IMPORT_DATABASE_CLOSED, brokerFileImportDatabaseClosedReason } from "@/lib/utils/broker-file-import-capability";
import { buildIqCapitalTradeDrafts, type IqCapitalExportTimeZone } from "@/lib/utils/iq-capital-report-preview";
import type { ParsedCsvData } from "@/lib/utils/trade-import";

export function IqCapitalFileSave({ file, name, zone, validRows, target, onPendingChange, onSaved }: {
  file: ParsedCsvData;
  name: string;
  zone: IqCapitalExportTimeZone | "";
  validRows: boolean;
  target: IqCapitalImportTarget;
  onPendingChange: (pending: boolean) => void;
  onSaved: () => void;
}) {
  const locale = useJournalLocale();
  const text = journalText(locale);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const request = useRef<{ settings: string; batchId: string } | null>(null);
  async function save() {
    if (!zone || !validRows || saved || running.current) return;
    running.current = true;
    setPending(true);
    onPendingChange(true);
    setMessage("");
    try {
      const drafts = await buildIqCapitalTradeDrafts(file, zone);
      if (!drafts) {
        setMessage(text("Die Datei enthält Zeilen, die vor der Übernahme geprüft werden müssen.", "The file contains rows that need review before saving."));
        return;
      }
      const settings = JSON.stringify([target.id, target.displayLabel, target.accountCurrency, zone]);
      if (request.current?.settings !== settings) request.current = { settings, batchId: crypto.randomUUID() };
      const result = await importTradeCsvEntries({
        ...drafts,
        batchId: request.current.batchId,
        fileName: name,
        accountId: target.id,
        accountLabel: target.displayLabel,
        accountCurrency: target.accountCurrency,
        iqExportTimeZone: zone,
      });
      if (result.success) {
        const count = result.importedCount ?? 0;
        const duplicates = result.duplicateCount ?? 0;
        const savedMessage = count === 1
          ? text("1 Trade gespeichert.", "1 trade saved.")
          : text(count + " Trades gespeichert.", count + " trades saved.");
        const duplicateMessage = duplicates === 1
          ? text("1 Dublette übersprungen.", "1 duplicate skipped.")
          : text(duplicates + " Dubletten übersprungen.", duplicates + " duplicates skipped.");
        setMessage(duplicates ? savedMessage + " " + duplicateMessage : savedMessage);
        setSaved(true);
        onSaved();
      } else {
        setMessage(
          "code" in result && result.code === BROKER_FILE_IMPORT_DATABASE_CLOSED
            ? text(brokerFileImportDatabaseClosedReason, "Database imports are paused. No trades were saved.")
            : result.message,
        );
      }
    } catch {
      setMessage(text("Der Speichervorgang konnte nicht bestätigt werden. Ein erneuter Versuch prüft denselben Importauftrag.", "Saving could not be confirmed. Retrying checks the same import request."));
    } finally {
      running.current = false;
      setPending(false);
      onPendingChange(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-white/10 p-4">
      <h3 className="font-medium text-white">{text("Ins Journal übernehmen", "Save to journal")}</h3>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <dl className="min-w-0 text-sm">
          <dt className="text-white/70">{text("Zielkonto", "Destination account")}</dt>
          <dd className="mt-1 break-words text-white">{target.displayLabel} · {target.accountCurrency}</dd>
        </dl>
        <button type="button" onClick={() => void save()} disabled={!zone || !validRows || saved || pending} className="rounded-full bg-orange-300 px-4 py-2 text-sm font-medium text-black disabled:opacity-40">
          {pending ? text("Speichert …", "Saving …") : text("Trades speichern", "Save trades")}
        </button>
      </div>
      {!validRows || !zone ? (
        <p className="text-sm text-white/70">
          {!validRows
            ? text("Für die Übernahme muss jede Trade-Zeile eindeutig sein und zum selben Quellkonto gehören.", "Every trade row must be valid and belong to the same source account.")
            : text("Wähle zuerst die Zeitzone des Exports.", "Choose the export time zone first.")}
        </p>
      ) : null}
      {message ? <p role="status" className="text-sm text-white/85">{message}</p> : null}
    </div>
  );
}
