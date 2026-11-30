import type { AuthError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

function getClient() {
  if (!supabase) throw new Error('Supabase is not configured. Add the project URL and publishable key to your environment.')
  return supabase
}

function throwAuthError(error: AuthError | null) {
  if (error) throw new Error(error.message)
}

export async function signUp(email: string, password: string) {
  const { data, error } = await getClient().auth.signUp({ email, password })
  throwAuthError(error)
  return data
}

export async function signIn(email: string, password: string) {
  const { data, error } = await getClient().auth.signInWithPassword({ email, password })
  throwAuthError(error)
  return data
}

export async function signOut() {
  const { error } = await getClient().auth.signOut()
  throwAuthError(error)
}

export async function requestPasswordReset(email: string) {
  const { error } = await getClient().auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
  })
  throwAuthError(error)
}

export async function updatePassword(password: string) {
  const { error } = await getClient().auth.updateUser({ password })
  throwAuthError(error)
}
