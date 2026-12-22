'use client'

import { useActionState } from 'react'
import { completePasswordReset } from '@/app/actions/password-recovery'
import { PasswordField } from '@/components/auth/password-field'
import { journalText, type JournalLocale } from '@/lib/i18n/journal'

export function PasswordRecoveryForm({ tokenHash, locale }: { tokenHash: string; locale: JournalLocale }) {
  const text = journalText(locale)
  const [error, submit, pending] = useActionState(completePasswordReset, null)
  const linkUsed = error === 'link-invalid' || error === 'update-failed'
  const fieldClassName = 'w-full rounded-xl border px-4 py-3 text-sm text-white outline-none placeholder:text-[#998a72]'
  const showLabel = text('Passwort anzeigen', 'Show password')
  const hideLabel = text('Passwort ausblenden', 'Hide password')
  const message = {
    'password-required': text('Gib ein neues Passwort ein.', 'Enter a new password.'),
    'passwords-mismatch': text('Die Passwörter stimmen nicht überein.', 'The passwords do not match.'),
    'link-invalid': text('Dieser Link ist ungültig oder abgelaufen. Fordere einen neuen an.', 'This link is invalid or has expired. Request a new one.'),
    'update-failed': text('Das Passwort konnte nicht geändert werden. Fordere einen neuen Link an und wähle ein anderes Passwort.', 'The password could not be changed. Request a new link and choose a different password.'),
  }

  return (
    <>
      {error ? <p role="alert" className="text-sm text-red-100">{message[error]}</p> : null}
      {linkUsed ? (
        <a href="/reset-password" className="eq-button-secondary inline-block rounded-xl px-4 py-3 text-sm font-semibold">
          {text('Neuen Link anfordern', 'Request a new link')}
        </a>
      ) : (
        <form action={submit} className="space-y-4">
          <input type="hidden" name="token_hash" value={tokenHash} />
          <PasswordField autoComplete="new-password" label={text('Neues Passwort', 'New password')}
            showLabel={showLabel} hideLabel={hideLabel} className={fieldClassName} />
          <PasswordField name="confirmPassword" autoComplete="new-password"
            label={text('Neues Passwort wiederholen', 'Repeat new password')}
            showLabel={showLabel} hideLabel={hideLabel} className={fieldClassName} />
          <button type="submit" disabled={pending} className="eq-button-primary w-full rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-60">
            {text('Passwort speichern', 'Save password')}
          </button>
        </form>
      )}
    </>
  )
}
