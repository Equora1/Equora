"use client";

import { useRef, useState } from "react";
import { importTradeCsvEntries, type TradeImportAccountSummary } from "@/app/actions/trade-import";
import { useJournalLocale } from "@/components/layout/journal-locale-provider";
import { journalText } from "@/lib/i18n/journal";
import { BROKER_FILE_IMPORT_DATABASE_CLOSED, brokerFileImportDatabaseClosedReason } from "@/lib/utils/broker-file-import-capability";
import { SUPPORTED_TRADE_CURRENCIES } from "@/lib/utils/currency";
import { buildIqCapitalTradeDrafts, type IqCapitalExportTimeZone } from "@/lib/utils/iq-capital-report-preview";
import { isExplicitCsvImportAccountLabel, type ParsedCsvData } from "@/lib/utils/trade-import";

const fieldClass = "rounded-xl border border-white/15 bg-[#1b1714] px-3 py-2 text-sm text-white";

export function IqCapitalFileSave({ file, name, zone, validRows, accounts, onPendingChange, onSaved }: {
  file: ParsedCsvData;
  name: string;
  zone: IqCapitalExportTimeZone | "";
  validRows: boolean;
  accounts: readonly TradeImportAccountSummary[];
  onPendingChange: (pending: boolean) => void;
  onSaved: () => void;
}) {
  const locale = useJournalLocale();
  const text = journalText(locale);
  const [accountId, setAccountId] = useState("");
  const [label, setLabel] = useState("");
  const [currency, setCurrency] = useState("");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const request = useRef<{ settings: string; batchId: string } | null>(null);
  const accountLabel = label.trim().replace(/\s+/g, " ");
  const ready = zone && validRows && isExplicitCsvImportAccountLabel(accountLabel) && currency;

  function chooseAccount(id: string) {
    const account = accounts.find((item) => item.id === id);
    setAccountId(account?.id ?? "");
    setLabel(account?.displayLabel ?? "");
    setCurrency(account?.accountCurrency ?? "");
    setMessage("");
  }

  async function save() {
    if (!ready || !zone || saved || running.current) return;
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
      const settings = JSON.stringify([accountId, accountLabel, currency, zone]);
      if (request.current?.settings !== settings) request.current = { settings, batchId: crypto.randomUUID() };
      const result = await importTradeCsvEntries({
        ...drafts,
        batchId: request.current.batchId,
        fileName: name,
        accountId: accountId || null,
        accountLabel,
        accountCurrency: currency,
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
      <p className="text-sm text-white/70">
        {text("Wähle für weitere Exporte desselben IQ-Capital-Kontos wieder dasselbe Zielkonto. Dort prüft Equora auf Dubletten.", "Choose the same destination for further exports from this IQ Capital account. Equora checks for duplicates within that account.")}
      </p>
      <fieldset disabled={pending || saved} className="flex flex-wrap items-end gap-3">
        {accounts.length ? (
          <label className="grid gap-1 text-sm text-white/85">
            {text("Zielkonto", "Destination account")}
            <select className={fieldClass} value={accountId} onChange={(event) => chooseAccount(event.target.value)}>
              <option value="">{text("Neues Zielkonto", "New destination account")}</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.displayLabel}</option>)}
            </select>
          </label>
        ) : null}
        {!accountId ? (
          <label className="grid gap-1 text-sm text-white/85">
            {text("Zielkonto benennen", "Name the destination account")}
            <input className={fieldClass} value={label} maxLength={60} onChange={(event) => setLabel(event.target.value)} placeholder="IQ Capital Futures" />
          </label>
        ) : null}
        <label className="grid gap-1 text-sm text-white/85">
          {text("Kontowährung", "Account currency")}
          <select className={fieldClass} value={currency} disabled={!!accountId} onChange={(event) => setCurrency(event.target.value)}>
            <option value="">{text("Bitte wählen", "Please choose")}</option>
            {SUPPORTED_TRADE_CURRENCIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => void save()} disabled={!ready || saved || pending} className="rounded-full bg-orange-300 px-4 py-2 text-sm font-medium text-black disabled:opacity-40">
          {pending ? text("Speichert …", "Saving …") : text("Trades speichern", "Save trades")}
        </button>
      </fieldset>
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
