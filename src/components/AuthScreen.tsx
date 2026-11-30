import { useState, type FormEvent } from 'react'
import { Activity, ArrowLeft, KeyRound, Mail } from 'lucide-react'
import { requestPasswordReset, signIn, signUp, updatePassword } from '../services/authService'

type AuthMode = 'login' | 'signup' | 'forgot' | 'reset'

export function AuthScreen({ recovery = false, initialError = '', onRecoveryComplete }: {
  recovery?: boolean
  initialError?: string
  onRecoveryComplete?: () => void
}) {
  const [mode, setMode] = useState<AuthMode>(recovery ? 'reset' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError)
  const [message, setMessage] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (mode === 'login') await signIn(email, password)
      else if (mode === 'signup') {
        const result = await signUp(email, password)
        if (!result.session) setMessage('Check your email to confirm your account, then sign in.')
      } else if (mode === 'forgot') {
        await requestPasswordReset(email)
        setMessage('If an account exists for this address, a password reset link is on its way.')
      } else {
        if (password !== confirmation) throw new Error('The passwords do not match.')
        await updatePassword(password)
        setMessage('Password updated. You can continue to your dashboard.')
        onRecoveryComplete?.()
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Authentication failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const heading = mode === 'login' ? 'Welcome back' : mode === 'signup' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Choose a new password'
  const description = mode === 'login' ? 'Sign in to access your cloud work logs.' : mode === 'signup' ? 'Create an account to securely sync your work logs.' : mode === 'forgot' ? 'We’ll email you a secure password reset link.' : 'Enter a new password for your account.'

  return <main className="auth-page">
    <section className="auth-card">
      <div className="auth-brand"><span className="brand-mark"><Activity size={21} /></span><strong>WorkLog</strong></div>
      <h1>{heading}</h1><p className="auth-description">{description}</p>
      <form onSubmit={event => void submit(event)}>
        {mode !== 'reset' && <div className="field"><label htmlFor="auth-email">Email address</label><div className="input-wrap"><Mail size={16} /><input id="auth-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required /></div></div>}
        {mode !== 'forgot' && <div className="field"><label htmlFor="auth-password">{mode === 'reset' ? 'New password' : 'Password'}</label><div className="input-wrap"><KeyRound size={16} /><input id="auth-password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={8} value={password} onChange={event => setPassword(event.target.value)} required /></div></div>}
        {mode === 'reset' && <div className="field"><label htmlFor="auth-confirm-password">Confirm new password</label><input id="auth-confirm-password" type="password" autoComplete="new-password" minLength={8} value={confirmation} onChange={event => setConfirmation(event.target.value)} required /></div>}
        {error && <div className="alert error" role="alert">{error}</div>}
        {message && <div className="alert success" role="status">{message}</div>}
        <button className="btn-primary auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Update password'}</button>
      </form>
      {mode === 'login' && <div className="auth-links"><button className="text-button" onClick={() => { setMode('forgot'); setError(''); setMessage('') }}>Forgot password?</button><span>New here? <button onClick={() => { setMode('signup'); setError(''); setMessage('') }}>Create an account</button></span></div>}
      {mode === 'signup' && <div className="auth-links"><span>Already registered? <button onClick={() => { setMode('login'); setError(''); setMessage('') }}>Sign in</button></span></div>}
      {(mode === 'forgot' || mode === 'reset') && <button className="text-button auth-back" onClick={() => { setMode('login'); setError(''); setMessage('') }}><ArrowLeft size={14} /> Back to sign in</button>}
      <p className="auth-security">Your work logs are private to your account.</p>
    </section>
  </main>
}
