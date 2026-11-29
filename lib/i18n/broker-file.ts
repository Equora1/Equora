import type { JournalLocale } from '@/lib/i18n/journal'
import {
  brokerFileImportCapability,
  brokerFileImportDatabaseClosedReason,
  brokerFileImportPilotPreviewOnlyReason,
} from '@/lib/utils/broker-file-import-capability'

export function getBrokerFileImportCopy(locale: JournalLocale) {
  if (locale === 'en') {
    return {
      preview: 'Preview file',
      blocked: 'Import unavailable',
      reason: brokerFileImportCapability.persistenceEnabled
        ? 'Saving a file depends on its format and whether database imports are open.'
        : 'You can preview the file. Saving trades from a file is unavailable.',
      pilot: 'Staging test. Equora checks database availability when you save.',
      previewOnly: 'This format is preview-only during the Staging test.',
      databaseClosed: 'Database imports are paused. No trades were saved.',
    }
  }

  return {
    preview: brokerFileImportCapability.previewActionLabel,
    blocked: brokerFileImportCapability.blockedActionLabel,
    reason: brokerFileImportCapability.blockedReason,
    pilot: 'Staging-Test. Equora prüft beim Speichern, ob der Import freigegeben ist.',
    previewOnly: brokerFileImportPilotPreviewOnlyReason,
    databaseClosed: brokerFileImportDatabaseClosedReason,
  }
}
