import { redirect } from 'next/navigation'
import { AuthPanel } from '@/components/auth/auth-panel'
import { getCurrentUser } from '@/lib/server/auth'
import { getJournalLocale, setJournalLocale } from '@/lib/server/journal-locale'
import { getAuthErrorText, getAuthSuccessText, getEmailConfirmationValue, getLoginNextPath } from '@/lib/i18n/auth'
import { journalLanguages, journalText } from '@/lib/i18n/journal'
import { hasSupabaseClientEnv } from '@/lib/supabase/config'

export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: { searchParams?: Promise<{
  error?: string
  error_code?: string
  success?: string
  next?: string
  logged_out?: string
  resend?: string
  token_hash?: string
  code?: string
}> }) {
  const [query, user, locale] = await Promise.all([searchParams, getCurrentUser(), getJournalLocale()])
  const params = query ?? {}
  const logoutBounce = params.logged_out === '1'

  if (user && !logoutBounce) redirect('/dashboard')

  const text = journalText(locale)
  const nextPath = getLoginNextPath(params.next)
  const tokenHash = getEmailConfirmationValue(params.token_hash)
  const legacyCode = getEmailConfirmationValue(params.code)
  const confirmation = tokenHash ? { name: 'token_hash' as const, value: tokenHash }
    : legacyCode ? { name: 'code' as const, value: legacyCode } : undefined
  const invalidLink = (!confirmation && (params.token_hash !== undefined || params.code !== undefined))
    || (typeof params.error_code === 'string' && params.error_code.startsWith('otp_')) || params.error === 'access_denied'
  const errorCode = invalidLink ? 'confirmation-link-invalid' : params.error
  const loginQuery = new URLSearchParams()
  if (params.next) loginQuery.set('next', nextPath)
  if (logoutBounce) loginQuery.set('logged_out', '1')
  if (typeof errorCode === 'string') loginQuery.set('error', errorCode)
  if (typeof params.success === 'string') loginQuery.set('success', params.success)
  if (params.resend === '1') loginQuery.set('resend', '1')
  if (confirmation) loginQuery.set(confirmation.name, confirmation.value)
  const returnPath = loginQuery.size ? `/login?${loginQuery}` : '/login'

  async function changeLoginLanguage(formData: FormData) {
    'use server'

    await setJournalLocale(formData.get('language'))
    redirect(returnPath)
  }

  const intro = hasSupabaseClientEnv()
    ? text('Melde dich an, um dein Journal zu öffnen.', 'Sign in to open your journal.')
    : text('Du nutzt die Demo.', 'You are using the demo.')

  return (
    <main lang={locale} className="flex min-h-screen items-center justify-center bg-[#080808] px-4 py-6 text-white sm:px-6 sm:py-10">
      <div className="w-full max-w-5xl space-y-6">
        <div className="rounded-[28px] border border-[#221e1a] bg-[#0d0d0d]/95 p-5 shadow-[0_24px_72px_rgba(0,0,0,0.48)] sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span aria-hidden="true" className="eq-brand-mark" />
              <p className="eq-display eq-text-gradient text-sm">Equora</p>
            </div>
            <form action={changeLoginLanguage} aria-label={text('Sprache wählen', 'Choose language')} className="flex gap-1">
              {journalLanguages.map(({ code, name }) => (
                <button
                  key={code}
                  type="submit"
                  name="language"
                  value={code}
                  lang={code}
                  aria-pressed={code === locale}
                  className={`rounded-full border px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f0a855]/60 ${code === locale ? 'border-[#f0a855]/55 text-[#f0a855]' : 'border-white/15 text-white/75'}`}
                >
                  {name}
                </button>
              ))}
            </form>
          </div>
          <h1 className="eq-display eq-text-gradient mt-4 text-[1.85rem] leading-none wrap-break-word sm:text-[2.65rem]">{text('Dein Trading-Journal', 'Your trading journal')}</h1>
          <p className="mt-4 max-w-2xl text-sm leading-7 text-[#998a72]">{intro}</p>
        </div>

        <AuthPanel
          nextPath={nextPath}
          error={getAuthErrorText(errorCode, locale)}
          success={getAuthSuccessText(params.success, locale)}
          confirmation={invalidLink ? undefined : confirmation}
          authAvailable={hasSupabaseClientEnv()}
          openResend={params.resend === '1' || params.success === 'confirm-email'
            || errorCode === 'email-unconfirmed' || errorCode === 'confirmation-link-invalid'}
          locale={locale}
        />
      </div>
    </main>
  )
}
