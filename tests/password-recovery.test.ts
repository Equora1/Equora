import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { completePasswordReset, requestPasswordReset } from '@/app/actions/password-recovery'
import ResetPasswordPage from '@/app/reset-password/page'

vi.mock('next/navigation', () => ({
  redirect: (url: string): never => { throw new Error(url) },
}))
vi.mock('@/lib/supabase/config', () => ({
  hasSupabaseClientEnv: () => true,
  supabaseUrl: 'https://auth.example.invalid',
  supabaseAnonKey: 'fixture-publishable-key',
}))
vi.mock('@/lib/server/journal-locale', () => ({
  getJournalLocale: async () => 'de',
}))

const tokenHash = 'fixture-recovery-token-hash'
const requestAuth = vi.fn<typeof fetch>()

function resetForm(password: string, confirmation = password) {
  const form = new FormData()
  form.set('token_hash', tokenHash)
  form.set('password', password)
  form.set('confirmPassword', confirmation)
  return form
}

function respondWithRecoverySession() {
  requestAuth.mockResolvedValueOnce(Response.json({
    access_token: 'fixture-recovery-access',
    refresh_token: 'fixture-recovery-refresh',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'fixture-user' },
  }))
}

beforeEach(() => {
  requestAuth.mockReset()
  requestAuth.mockImplementation(async () => { throw new Error('Unexpected auth request') })
  vi.stubGlobal('fetch', requestAuth)
})

afterEach(() => vi.unstubAllGlobals())

it('renders the reset form without consuming the link on GET', async () => {
  const page = await ResetPasswordPage({ searchParams: Promise.resolve({ token_hash: tokenHash }) })

  expect(renderToStaticMarkup(page)).toContain('Neues Passwort wiederholen')
  expect(requestAuth).not.toHaveBeenCalled()
})

it.each([200, 400])('shows the same mail request response for provider status %s', async (status) => {
  requestAuth.mockResolvedValueOnce(Response.json(
    status === 200 ? {} : { code: 'user_not_found', message: 'Fixture rejection' },
    { status },
  ))
  const form = new FormData()
  form.set('email', '  test@example.invalid ')

  await expect(requestPasswordReset(form)).rejects.toThrow('/reset-password?sent=1')
  expect(requestAuth).toHaveBeenCalledTimes(1)
  const [url, options] = requestAuth.mock.calls[0]
  expect(String(url)).toBe('https://auth.example.invalid/auth/v1/recover')
  expect(JSON.parse(String(options?.body))).toMatchObject({ email: 'test@example.invalid' })
})

it('validates the email before sending a request', async () => {
  const form = new FormData()
  form.set('email', 'not-an-address')

  await expect(requestPasswordReset(form)).rejects.toThrow('/reset-password?error=email')
  expect(requestAuth).not.toHaveBeenCalled()
})

it('checks matching passwords before verifying the one-time token', async () => {
  await expect(completePasswordReset(null, resetForm('fixture-password', 'typo'))).resolves.toBe('passwords-mismatch')
  expect(requestAuth).not.toHaveBeenCalled()
})

it('leaves the password untouched when the recovery token was rejected', async () => {
  requestAuth.mockResolvedValueOnce(Response.json({ code: 'otp_expired', message: 'Fixture expired' }, { status: 403 }))

  await expect(completePasswordReset(null, resetForm('fixture-password'))).resolves.toBe('link-invalid')
  expect(requestAuth).toHaveBeenCalledTimes(1)
})

it.each([true, false])('uses the isolated recovery session for password update and logout (success: %s)', async (success) => {
  respondWithRecoverySession()
  requestAuth.mockResolvedValueOnce(success
    ? Response.json({ id: 'fixture-user' })
    : Response.json({ code: 'weak_password', message: 'Fixture rejection' }, { status: 422 }))
  requestAuth.mockResolvedValueOnce(new Response(null, { status: 204 }))

  const operation = completePasswordReset(null, resetForm('fixture-password'))
  if (success) {
    await expect(operation).rejects.toThrow('/login?success=password-reset-complete')
  } else {
    await expect(operation).resolves.toBe('update-failed')
  }

  expect(requestAuth.mock.calls.map(([url]) => String(url))).toEqual([
    'https://auth.example.invalid/auth/v1/verify',
    'https://auth.example.invalid/auth/v1/user',
    'https://auth.example.invalid/auth/v1/logout?scope=local',
  ])
  const [, verification] = requestAuth.mock.calls[0]
  const [, update] = requestAuth.mock.calls[1]
  const [, logout] = requestAuth.mock.calls[2]
  expect(JSON.parse(String(verification?.body))).toMatchObject({ type: 'recovery', token_hash: tokenHash })
  expect(JSON.parse(String(update?.body))).toEqual({
    password: 'fixture-password',
    code_challenge: null,
    code_challenge_method: null,
  })
  expect(update?.method).toBe('PUT')
  expect(new Headers(update?.headers).get('authorization')).toBe('Bearer fixture-recovery-access')
  expect(new Headers(logout?.headers).get('authorization')).toBe('Bearer fixture-recovery-access')
})
