import { redirect } from 'next/navigation'
import { requestPasswordReset } from '@/app/actions/password-recovery'
import { PasswordRecoveryForm } from '@/components/auth/password-recovery-form'
import { getEmailConfirmationValue } from '@/lib/i18n/auth'
import { journalText } from '@/lib/i18n/journal'
import { getJournalLocale } from '@/lib/server/journal-locale'
import { hasSupabaseClientEnv } from '@/lib/supabase/config'

export const dynamic = 'force-dynamic'

export default async function ResetPasswordPage({ searchParams }: { searchParams?: Promise<{
  token_hash?: string | string[]
  sent?: string
  error?: string
}> }) {
  if (!hasSupabaseClientEnv()) redirect('/login?error=demo')

  const [params, locale] = await Promise.all([searchParams, getJournalLocale()])
  const text = journalText(locale)
  const tokenHash = getEmailConfirmationValue(params?.token_hash)
  const emailLabel = text('E-Mail-Adresse', 'Email address')

  return (
    <main lang={locale} className="flex min-h-screen items-center justify-center bg-[#080808] px-4 py-6 text-white">
      <section className="eq-card w-full max-w-md space-y-4 rounded-[1.1rem] p-5 sm:p-8">
        <h1 className="eq-display eq-text-gradient text-2xl">
          {text('Passwort zurücksetzen', 'Reset password')}
        </h1>
        {tokenHash ? <PasswordRecoveryForm tokenHash={tokenHash} locale={locale} /> : (
          <>
            {params?.token_hash !== undefined ? (
              <p role="alert" className="text-sm text-red-100">{text('Dieser Link ist ungültig. Fordere einen neuen Link an.', 'This link is invalid. Request a new one.')}</p>
            ) : null}
            {params?.error === 'email' ? (
              <p role="alert" className="text-sm text-red-100">{text('Gib eine gültige E-Mail-Adresse ein.', 'Enter a valid email address.')}</p>
            ) : null}
            {params?.sent === '1' ? (
              <p role="status" className="text-sm text-[#f0a855]">
                {text('Falls zu dieser Adresse ein Konto besteht, erhältst du einen Link. Prüfe auch den Spamordner.', 'If an account exists for this address, you’ll receive a link. Check your spam folder too.')}
              </p>
            ) : null}
            <form action={requestPasswordReset} className="space-y-4">
              <label className="block space-y-2 text-sm text-white/85">
                <span>{emailLabel}</span>
                <input type="email" name="email" autoComplete="email" maxLength={254} required
                  className="w-full rounded-xl border px-4 py-3 text-sm text-white outline-none" />
              </label>
              <button type="submit" className="eq-button-primary w-full rounded-xl px-4 py-3 text-sm font-semibold">
                {text('Link anfordern', 'Request link')}
              </button>
            </form>
          </>
        )}
        <a href="/login" className="inline-block text-sm text-[#f0a855] underline-offset-4 hover:underline">
          {text('Zur Anmeldung', 'Back to sign in')}
        </a>
      </section>
    </main>
  )
}
