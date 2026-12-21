'use server'

import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getEmailConfirmationValue, getLoginNextPath } from '@/lib/i18n/auth'
import { createSupabaseAuthServerClient } from '@/lib/supabase/server-auth'
import { hasSupabaseClientEnv } from '@/lib/supabase/config'
import { tradingCheckInLoginCookie } from '@/lib/utils/trading-check-in'

async function requestTradingCheckIn() {
  const cookieStore = await cookies()
  // The browser consumes this flag. It contains no session or account information.
  cookieStore.set(tradingCheckInLoginCookie, '1', {
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 120,
  })
}

function authRedirect(path: string, params: Record<string, string>): never {
  const query = new URLSearchParams(params)
  redirect(`${path}?${query.toString()}`)
}

function getAuthErrorCode(error: { code?: string; message: string }) {
  const lower = error.message.toLowerCase()
  if (error.code === 'invalid_credentials' || lower.includes('invalid login credentials')) return 'invalid-credentials'
  if (error.code === 'email_not_confirmed' || lower.includes('email not confirmed')) return 'email-unconfirmed'
  if (error.code === 'over_request_rate_limit' || error.code === 'over_email_send_rate_limit') return 'try-later'
  return 'auth-failed'
}

export async function loginWithPassword(formData: FormData) {
  const email = String(formData.get('email') || '').trim()
  const password = String(formData.get('password') || '')
  const next = getLoginNextPath(formData.get('next'))

  if (!hasSupabaseClientEnv()) authRedirect('/login', { error: 'demo', next })
  if (!email || !password) authRedirect('/login', { error: 'missing-credentials', next })

  const supabase = await createSupabaseAuthServerClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) authRedirect('/login', { error: getAuthErrorCode(error), next })

  await requestTradingCheckIn()
  revalidatePath('/', 'layout')
  redirect(next)
}

export async function signupWithPassword(formData: FormData) {
  const email = String(formData.get('email') || '').trim()
  const password = String(formData.get('password') || '')

  if (!hasSupabaseClientEnv()) authRedirect('/login', { error: 'demo' })
  if (!email || !password) authRedirect('/login', { error: 'missing-credentials' })

  const supabase = await createSupabaseAuthServerClient()
  const { data, error } = await supabase.auth.signUp({ email, password })
  if (error) authRedirect('/login', { error: getAuthErrorCode(error) })
  if (!data.session) authRedirect('/login', { success: 'confirm-email' })

  await requestTradingCheckIn()
  revalidatePath('/', 'layout')
  redirect('/dashboard')
}

export async function confirmSignupEmail(formData: FormData) {
  if (!hasSupabaseClientEnv()) authRedirect('/login', { error: 'demo' })

  const tokenHash = getEmailConfirmationValue(formData.get('token_hash'))
  const legacyCode = getEmailConfirmationValue(formData.get('code'))
  const confirmation = tokenHash ?? legacyCode
  if (!confirmation) authRedirect('/login', { error: 'confirmation-link-invalid' })

  const supabase = await createSupabaseAuthServerClient()
  const result = tokenHash
    ? await supabase.auth.verifyOtp({ token_hash: confirmation, type: 'email' })
    : await supabase.auth.exchangeCodeForSession(confirmation)
  if (result.error || !result.data.session) authRedirect('/login', { error: 'confirmation-link-invalid' })

  await requestTradingCheckIn()
  revalidatePath('/', 'layout')
  redirect('/dashboard')
}

export async function resendSignupConfirmation(formData: FormData) {
  if (!hasSupabaseClientEnv()) authRedirect('/login', { error: 'demo' })

  const email = String(formData.get('email') || '').trim()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    authRedirect('/login', { error: 'confirmation-email-required', resend: '1' })
  }

  const supabase = await createSupabaseAuthServerClient()
  await supabase.auth.resend({ type: 'signup', email })
  // Give the same response for pending, confirmed and unregistered addresses.
  authRedirect('/login', { success: 'confirmation-requested' })
}
