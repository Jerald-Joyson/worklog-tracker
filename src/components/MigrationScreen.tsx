import { useEffect, useState } from 'react'
import { ArrowRight, Check, CloudUpload, RefreshCw } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import type { MigrationResult } from '../services/migrationService'
import { getMigrationCounts, migrateLocalWorkLogs } from '../services/migrationService'
import { db } from '../db'

export function MigrationScreen({ user, onComplete, onSkip }: {
  user: User
  onComplete: () => void
  onSkip: () => void
}) {
  const [counts, setCounts] = useState<{ local: number; cloud: number; ready: number } | null>(null)
  const [result, setResult] = useState<MigrationResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null)

  async function reloadCounts() {
    setError('')
    try {
      setCounts(await getMigrationCounts(user.id))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not inspect local and cloud work logs.')
    }
  }

  useEffect(() => { void reloadCounts() }, [user.id])

  async function migrate() {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const local = await db.workLogs.toArray()
      setProgress({ completed: 0, total: local.length })
      const summary = await migrateLocalWorkLogs(user.id, local, (completed, total) => setProgress({ completed, total }))
      setResult(summary)
      setCounts(await getMigrationCounts(user.id))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Migration could not be completed. Your local records remain safe.')
    } finally {
      setBusy(false)
    }
  }

  const complete = Boolean(result && result.failed === 0)
  return <main className="auth-page">
    <section className="auth-card migration-card">
      <div className="migration-icon"><CloudUpload size={23} /></div>
      <div className="eyebrow">LOCAL DATA FOUND</div>
      <h1>Move your work logs to the cloud?</h1>
      <p className="auth-description">Your existing browser records will be copied to your account. Local records are never deleted, and matching UUIDs will not overwrite cloud records.</p>
      {!counts && !error && <div className="empty-compact">Checking your local and cloud record counts…</div>}
      {counts && <div className="migration-counts">
        <div><span>Local records</span><strong>{counts.local}</strong></div>
        <div><span>Cloud records</span><strong>{counts.cloud}</strong></div>
        <div><span>Ready to migrate</span><strong>{counts.ready}</strong></div>
      </div>}
      {result && <div className={`migration-summary ${complete ? 'complete' : ''}`} role="status">
        {complete && <Check size={17} />}
        <strong>{complete ? 'Migration checked' : 'Migration needs attention'}</strong>
        <span>{result.migrated} migrated · {result.alreadyExisting} already existed · {result.failed} failed</span>
      </div>}
      {busy && progress && <div className="migration-progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.completed}>
        <div><span>Uploading batches</span><strong>{progress.completed} / {progress.total}</strong></div>
        <span className="migration-progress-track"><i style={{ width: `${progress.total ? progress.completed / progress.total * 100 : 0}%` }} /></span>
      </div>}
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="form-actions migration-actions">
        <button className="btn-secondary" onClick={onSkip} disabled={busy}>Not now</button>
        <button className="btn-secondary" onClick={() => void reloadCounts()} disabled={busy}><RefreshCw size={15} /> Refresh counts</button>
        {complete
          ? <button className="btn-primary" onClick={onComplete}><Check size={15} /> Continue to dashboard</button>
          : <button className="btn-primary" onClick={() => void migrate()} disabled={busy || !counts?.local}>{busy ? 'Migrating…' : 'Confirm and migrate'} <ArrowRight size={15} /></button>}
      </div>
      <p className="migration-note">Records without start times remain incomplete; no time will be invented. Failed records can be retried from this screen.</p>
    </section>
  </main>
}
