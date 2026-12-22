import { confirmSignupEmail, loginWithPassword, resendSignupConfirmation, signupWithPassword } from '@/app/actions/auth'
import { PasswordField } from '@/components/auth/password-field'
import { journalText, type JournalLocale } from '@/lib/i18n/journal'

export function AuthPanel({ nextPath, error, success, confirmation, authAvailable, openResend, locale }: {
  nextPath: string
  error?: string
  success?: string
  confirmation?: { name: 'token_hash' | 'code'; value: string }
  authAvailable?: boolean
  openResend?: boolean
  locale: JournalLocale
}) {
  const text = journalText(locale)
  const email = text('E-Mail-Adresse', 'Email address')
  const password = text('Passwort', 'Password')
  const showPassword = text('Passwort anzeigen', 'Show password')
  const hidePassword = text('Passwort ausblenden', 'Hide password')
  const fieldClassName = 'w-full rounded-xl border px-4 py-3 text-sm text-white outline-none placeholder:text-[#998a72]'
  const formClassName = 'eq-card min-w-0 rounded-[1.1rem] p-4 sm:p-6'
  const headingClassName = 'eq-display eq-text-gradient text-2xl leading-tight wrap-break-word sm:text-[1.85rem]'

  return (
    <div className="grid gap-4 md:grid-cols-2 md:gap-6">
      {error ? <div role="alert" className="col-span-full rounded-xl border border-[#e5484d]/25 bg-[#e5484d]/10 px-4 py-3 text-sm text-red-100">{error}</div> : null}
      {success ? <div role="status" className="col-span-full rounded-xl border border-[#c8823a]/25 bg-[#c8823a]/10 px-4 py-3 text-sm text-[#f0a855]">{success}</div> : null}
      {confirmation ? (
        <form action={confirmSignupEmail} className={`${formClassName} col-span-full`}>
          <input type="hidden" name={confirmation.name} value={confirmation.value} />
          <h2 className={headingClassName}>{text('E-Mail bestätigen', 'Confirm email')}</h2>
          <button type="submit" className="eq-button-primary mt-4 rounded-xl px-4 py-3 text-sm font-semibold">
            {text('E-Mail-Adresse bestätigen', 'Confirm email address')}
          </button>
        </form>
      ) : null}

      <form action={loginWithPassword} className={formClassName}>
        <input type="hidden" name="next" value={nextPath} />
        <h2 className={headingClassName}>{text('Einloggen', 'Sign in')}</h2>

        <div className="mt-6 space-y-4">
          <input type="email" name="email" autoComplete="username" aria-label={email} placeholder={email} required className={fieldClassName} />
          <PasswordField autoComplete="current-password" label={password} showLabel={showPassword}
            hideLabel={hidePassword} className={fieldClassName} />
        </div>
        <button type="submit" className="eq-button-primary mt-6 w-full rounded-xl px-4 py-3 text-sm font-semibold hover:opacity-95">{text('Einloggen', 'Sign in')}</button>
        {authAvailable ? (
          <a href="/reset-password" className="mt-4 inline-block text-sm text-[#f0a855] underline-offset-4 hover:underline">
            {text('Passwort vergessen?', 'Forgot your password?')}
          </a>
        ) : null}
      </form>

      <form action={signupWithPassword} className={formClassName}>
        <h2 className={headingClassName}>{text('Registrieren', 'Register')}</h2>

        <div className="mt-6 space-y-4">
          <input type="email" name="email" autoComplete="username" aria-label={email} placeholder={email} required className={fieldClassName} />
          <PasswordField autoComplete="new-password" label={password} showLabel={showPassword}
            hideLabel={hidePassword} className={fieldClassName} />
        </div>
        <button type="submit" className="eq-button-secondary mt-6 w-full rounded-xl px-4 py-3 text-sm font-semibold hover:opacity-95">{text('Konto erstellen', 'Create account')}</button>
      </form>
      {authAvailable && !confirmation ? (
        <details open={openResend || undefined} className={`${formClassName} col-span-full`}>
          <summary className="cursor-pointer text-sm text-[#f0a855]">{text('Bestätigungslink erneut senden', 'Resend confirmation link')}</summary>
          <form action={resendSignupConfirmation} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="grid grow gap-2 text-sm text-white/85">
              {email}
              <input type="email" name="email" autoComplete="email" maxLength={254} required className={fieldClassName} />
            </label>
            <button type="submit" className="eq-button-secondary rounded-xl px-4 py-3 text-sm font-semibold">
              {text('Neue E-Mail anfordern', 'Request a new email')}
            </button>
          </form>
        </details>
      ) : null}
    </div>
  )
}
