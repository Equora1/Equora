import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { confirmSignupEmail, loginWithPassword, resendSignupConfirmation, signupWithPassword } from '@/app/actions/auth'
import LoginPage from '@/app/login/page'
import { getAuthErrorText, getAuthSuccessText } from '@/lib/i18n/auth'
import { tradingCheckInLoginCookie } from '@/lib/utils/trading-check-in'

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  resend: vi.fn(),
  redirect: vi.fn((path: string): never => { throw new Error(path) }),
  revalidatePath: vi.fn(),
  isConfigured: vi.fn(),
  setCookie: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: auth.revalidatePath }))
vi.mock('next/headers', () => ({ cookies: async () => ({ set: auth.setCookie }) }))
vi.mock('next/navigation', () => ({ redirect: auth.redirect }))
vi.mock('@/lib/supabase/config', () => ({ hasSupabaseClientEnv: auth.isConfigured }))
vi.mock('@/lib/supabase/server-auth', () => ({
  createSupabaseAuthServerClient: async () => ({ auth }),
}))
vi.mock('@/lib/server/auth', () => ({ getCurrentUser: async () => null }))
vi.mock('@/lib/server/journal-locale', () => ({
  getJournalLocale: async () => 'de',
  setJournalLocale: vi.fn(),
}))

function authForm(next?: string) {
  const form = new FormData()
  form.set('email', 'demo@example.test')
  form.set('password', 'fixture-password')
  if (next) form.set('next', next)
  return form
}

describe('login and registration language', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.isConfigured.mockReturnValue(true)
    auth.signInWithPassword.mockResolvedValue({ error: null })
  })

  it('preserves the journal destination and displays the same login error in either language', async () => {
    const next = '/trades?tab=history'
    auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    await expect(loginWithPassword(authForm(next))).rejects.toThrow('/login?error=invalid-credentials&next=%2Ftrades%3Ftab%3Dhistory')
    expect(getAuthErrorText('invalid-credentials', 'de')).toBe('E-Mail-Adresse oder Passwort stimmen nicht.')
    expect(getAuthErrorText('invalid-credentials', 'en')).toBe('The email address or password is incorrect.')
    expect(auth.revalidatePath).not.toHaveBeenCalled()
    expect(auth.setCookie).not.toHaveBeenCalled()
  })

  it('localizes the email confirmation after registration', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null })
    await expect(signupWithPassword(authForm())).rejects.toThrow('/login?success=confirm-email')
    expect(getAuthSuccessText('confirm-email', 'de')).toContain('Bestätige jetzt deine E-Mail-Adresse')
    expect(getAuthSuccessText('confirm-email', 'en')).toContain('Confirm your email address')
    expect(auth.setCookie).not.toHaveBeenCalled()
  })

  it('retains the normal journal destination after sign-in', async () => {
    await expect(loginWithPassword(authForm('/trades?tab=history'))).rejects.toThrow('/trades?tab=history')
    expect(auth.revalidatePath).toHaveBeenCalledWith('/', 'layout')
    expect(auth.setCookie).toHaveBeenCalledExactlyOnceWith(tradingCheckInLoginCookie, '1', expect.objectContaining({
      path: '/',
      sameSite: 'lax',
      maxAge: 120,
    }))
  })

  it('requests the check-in when registration immediately establishes a session', async () => {
    auth.signUp.mockResolvedValue({ data: { session: {} }, error: null })
    await expect(signupWithPassword(authForm())).rejects.toThrow('/dashboard')
    expect(auth.setCookie).toHaveBeenCalledOnce()
  })

  it('does not request a check-in for demo sign-in', async () => {
    auth.isConfigured.mockReturnValue(false)
    await expect(loginWithPassword(authForm())).rejects.toThrow('/login?error=demo')
    expect(auth.setCookie).not.toHaveBeenCalled()
  })

  it('defaults to the dashboard if the login destination is not a local path', async () => {
    await expect(loginWithPassword(authForm('https://example.test'))).rejects.toThrow('/dashboard')
  })

  it('confirms the emailed link without requiring the browser that registered', async () => {
    const form = authForm('https://example.test')
    const tokenHash = 'a'.repeat(64)
    form.set('token_hash', tokenHash)
    auth.verifyOtp.mockResolvedValue({ data: { session: {} }, error: null })
    await expect(confirmSignupEmail(form)).rejects.toThrow('/dashboard')
    expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ token_hash: tokenHash, type: 'email' })
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled()
    expect(auth.setCookie).toHaveBeenCalledOnce()
  })

  it('exchanges the earlier PKCE confirmation code with the existing Supabase client', async () => {
    const form = new FormData()
    const code = 'd40ea93c-6e8d-4c93-a3ee-439070ea7a97'
    form.set('code', code)
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session: {} }, error: null })
    await expect(confirmSignupEmail(form)).rejects.toThrow('/dashboard')
    expect(auth.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith(code)
    expect(auth.verifyOtp).not.toHaveBeenCalled()
  })

  it('offers recovery for expired confirmations without echoing the provider error', async () => {
    const form = new FormData()
    form.set('token_hash', 'b'.repeat(64))
    auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: { code: 'otp_expired', message: 'provider detail' } })
    await expect(confirmSignupEmail(form)).rejects.toThrow('/login?error=confirmation-link-invalid')
    expect(getAuthErrorText('confirmation-link-invalid', 'de')).toContain('Fordere eine neue E-Mail an')
    expect(getAuthErrorText('confirmation-link-invalid', 'en')).toContain('Request a new email')
    expect(auth.setCookie).not.toHaveBeenCalled()
  })

  it('rejects malformed links before asking Supabase to verify them', async () => {
    const form = new FormData()
    form.set('token_hash', 'https://example.test')
    await expect(confirmSignupEmail(form)).rejects.toThrow('/login?error=confirmation-link-invalid')
    expect(auth.verifyOtp).not.toHaveBeenCalled()
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled()
  })

  it('requests a new signup email with the same response regardless of account status', async () => {
    for (const error of [null, { code: 'user_not_found' }]) {
      auth.resend.mockResolvedValueOnce({ error })
      await expect(resendSignupConfirmation(authForm())).rejects.toThrow('/login?success=confirmation-requested')
    }
    expect(auth.resend).toHaveBeenCalledTimes(2)
    expect(auth.resend).toHaveBeenLastCalledWith({ type: 'signup', email: 'demo@example.test' })
    expect(auth.setCookie).not.toHaveBeenCalled()
  })

  it('uses the Supabase machine error to identify an unconfirmed address', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { code: 'email_not_confirmed', message: 'provider detail' } })
    await expect(loginWithPassword(authForm())).rejects.toThrow('/login?error=email-unconfirmed')
  })

  it('renders the confirmation button without consuming a newly opened email link', async () => {
    const markup = renderToStaticMarkup(await LoginPage({ searchParams: Promise.resolve({ token_hash: 'c'.repeat(64) }) }))
    expect(markup).toContain('E-Mail-Adresse bestätigen')
    expect(markup).toContain('name="token_hash"')
    expect(auth.verifyOtp).not.toHaveBeenCalled()
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled()
  })

  it('explains an expired provider link and opens the resend option', async () => {
    const markup = renderToStaticMarkup(await LoginPage({
      searchParams: Promise.resolve({ error: 'access_denied', error_code: 'otp_expired' }),
    }))
    expect(markup).toContain('Dieser Bestätigungslink funktioniert nicht mehr.')
    expect(markup).toContain('Neue E-Mail anfordern')
    expect(markup).toContain('<details open=""')
    expect(auth.verifyOtp).not.toHaveBeenCalled()
  })
})
