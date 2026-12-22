'use server'

import { createClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import { getEmailConfirmationValue } from '@/lib/i18n/auth'
import { hasSupabaseClientEnv, supabaseAnonKey, supabaseUrl } from '@/lib/supabase/config'

export type PasswordResetError = 'password-required' | 'passwords-mismatch' | 'link-invalid' | 'update-failed'

function createRecoveryClient() {
  // Keep the recovery session separate from whichever account is signed in in the browser.
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export async function requestPasswordReset(formData: FormData) {
  if (!hasSupabaseClientEnv()) redirect('/login?error=demo')

  const value = formData.get('email')
  const email = typeof value === 'string' ? value.trim() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) redirect('/reset-password?error=email')

  try {
    await createRecoveryClient().auth.resetPasswordForEmail(email)
  } catch {
    // Keep the response generic, regardless of account existence or mail delivery.
  }
  redirect('/reset-password?sent=1')
}

export async function completePasswordReset(_previous: PasswordResetError | null, formData: FormData): Promise<PasswordResetError | null> {
  const tokenHash = getEmailConfirmationValue(formData.get('token_hash'))
  if (!hasSupabaseClientEnv() || !tokenHash) return 'link-invalid'

  const password = formData.get('password')
  if (typeof password !== 'string' || !password.length) return 'password-required'
  if (password !== formData.get('confirmPassword')) return 'passwords-mismatch'

  const { auth } = createRecoveryClient()
  let verified = false
  try {
    const result = await auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
    if (result.error || !result.data.session) return 'link-invalid'

    verified = true
    const update = await auth.updateUser({ password })
    if (update.error) return 'update-failed'
  } catch {
    return verified ? 'update-failed' : 'link-invalid'
  } finally {
    if (verified) await auth.signOut({ scope: 'local' }).catch(() => undefined)
  }

  redirect('/login?success=password-reset-complete')
}
