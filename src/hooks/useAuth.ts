import { useEffect, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }

    let receivedAuthEvent = false
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      receivedAuthEvent = true
      setSession(nextSession)
      setLoading(false)
      setError('')
    })

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (receivedAuthEvent) return
      if (sessionError) setError(sessionError.message)
      setSession(data.session)
      setLoading(false)
    }).catch((reason: unknown) => {
      if (receivedAuthEvent) return
      setError(reason instanceof Error ? reason.message : 'Could not restore your sign-in session.')
      setLoading(false)
    })

    return () => subscription.unsubscribe()
  }, [])

  return { user: session?.user ?? null as User | null, loading, error }
}
