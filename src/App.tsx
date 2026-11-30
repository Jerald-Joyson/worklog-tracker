import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Activity, Archive, BriefcaseBusiness, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Copy, Download,
  FileText, FolderKanban, Home, List, LogOut, Pencil, Plus, Search, Settings as SettingsIcon, Trash2, Upload, UserRound, X,
} from 'lucide-react'
import { db } from './db'
import { CATEGORIES, type AppSettings, type Category, type WorkLog, type WorkLogBackup } from './types'
import { useAuth } from './hooks/useAuth'
import { isSupabaseConfigured } from './lib/supabase'
import { AuthScreen } from './components/AuthScreen'
import { MigrationScreen } from './components/MigrationScreen'
import { signOut } from './services/authService'
import { createWorkLog, deleteWorkLog as deleteCloudWorkLog, getWorkLogIds, getWorkLogs, importWorkLogBatch, replaceWorkLogs, searchWorkLogs, updateWorkLog as updateCloudWorkLog } from './services/workLogService'
import { getMigrationCounts } from './services/migrationService'

const APP_VERSION = '0.1.0'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const emptyForm = () => ({
  workDate: today(),
  startTime: '',
  taskTitle: '',
  description: '',
  hours: '1',
  minutes: '0',
  category: 'Development' as Category,
  projectName: '',
})
type WorkLogForm = ReturnType<typeof emptyForm>
type Screen = 'dashboard' | 'add' | 'history' | 'settings'
type DateFilter = 'all' | 'today' | 'yesterday' | 'this-week' | 'last-week' | 'this-month' | 'last-month' | 'custom'
type BackupPreview = { payload: WorkLogBackup; fileName: string }

function today() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function dateString(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function shiftDate(value: string, days: number) {
  const date = new Date(`${value}T00:00:00`)
  date.setDate(date.getDate() + days)
  return dateString(date)
}

function formatDuration(mins: number) {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, options)
}

function formatTime(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function formatTimeRange(log: WorkLog) {
  if (!log.startTime) return null
  const [hours, minutes] = log.startTime.split(':').map(Number)
  const endTotal = hours * 60 + minutes + log.durationMinutes
  const endTime = `${String(Math.floor((endTotal % 1440) / 60)).padStart(2, '0')}:${String(endTotal % 60).padStart(2, '0')}`
  const dayOffset = Math.floor(endTotal / 1440)
  const dayLabel = dayOffset === 1 ? ' · next day' : dayOffset > 1 ? ` · +${dayOffset} days` : ''
  return `${formatTime(log.startTime)} – ${formatTime(endTime)}${dayLabel}`
}

function validDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00`)
  return !Number.isNaN(date.getTime()) && dateString(date) === value
}

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validWorkLog(value: unknown): value is WorkLog {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && UUID_PATTERN.test(value.id)
    && typeof value.workDate === 'string' && validDate(value.workDate)
    && (value.startTime === undefined || (typeof value.startTime === 'string' && TIME_PATTERN.test(value.startTime)))
    && typeof value.taskTitle === 'string' && value.taskTitle.trim().length > 0
    && typeof value.description === 'string' && value.description.trim().length > 0
    && typeof value.durationMinutes === 'number' && Number.isSafeInteger(value.durationMinutes) && value.durationMinutes > 0
    && typeof value.category === 'string' && (CATEGORIES as readonly string[]).includes(value.category)
    && (value.projectName === undefined || typeof value.projectName === 'string')
    && validTimestamp(value.createdAt)
    && validTimestamp(value.updatedAt)
}

function validateBackup(value: unknown): WorkLogBackup {
  if (!isRecord(value) || value.formatVersion !== 1 || typeof value.exportedAt !== 'string'
    || Number.isNaN(Date.parse(value.exportedAt)) || typeof value.applicationVersion !== 'string'
    || !Array.isArray(value.records) || !value.records.every(validWorkLog) || !isRecord(value.settings)) {
    throw new Error('This file is not a valid WorkLog backup.')
  }
  const { defaultCategory, categories, projects } = value.settings
  if (typeof defaultCategory !== 'string' || !(CATEGORIES as readonly string[]).includes(defaultCategory)
    || !Array.isArray(categories) || categories.length !== CATEGORIES.length
    || !categories.every(category => typeof category === 'string' && (CATEGORIES as readonly string[]).includes(category))
    || new Set(categories).size !== CATEGORIES.length
    || !Array.isArray(projects) || !projects.every(project => typeof project === 'string' && project.length > 0)
    || new Set(projects).size !== projects.length) {
    throw new Error('The backup settings or category/project information is invalid.')
  }
  const records = (value.records as WorkLog[]).map(record => ({
    id: record.id,
    workDate: record.workDate,
    startTime: record.startTime,
    taskTitle: record.taskTitle,
    description: record.description,
    durationMinutes: record.durationMinutes,
    category: record.category,
    projectName: record.projectName,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }))
  const ids = new Set<string>()
  for (const record of records) {
    if (ids.has(record.id)) throw new Error('The backup contains duplicate work-log IDs.')
    ids.add(record.id)
  }
  return {
    formatVersion: 1,
    exportedAt: value.exportedAt as string,
    applicationVersion: value.applicationVersion as string,
    records,
    settings: { defaultCategory: defaultCategory as Category, categories: categories as Category[], projects: projects as string[] },
  }
}

function getWeekStart(value: string) {
  const date = new Date(`${value}T00:00:00`)
  const offset = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - offset)
  return dateString(date)
}

function isWithinFilter(logDate: string, filter: DateFilter, from: string, to: string) {
  const currentDate = today()
  const thisWeek = getWeekStart(currentDate)
  const thisMonth = `${currentDate.slice(0, 7)}-01`
  switch (filter) {
    case 'today': return logDate === currentDate
    case 'yesterday': return logDate === shiftDate(currentDate, -1)
    case 'this-week': return logDate >= thisWeek && logDate <= currentDate
    case 'last-week': return logDate >= shiftDate(thisWeek, -7) && logDate < thisWeek
    case 'this-month': return logDate >= thisMonth && logDate <= currentDate
    case 'last-month': {
      const lastMonth = new Date(Number(currentDate.slice(0, 4)), Number(currentDate.slice(5, 7)) - 2, 1)
      const start = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}-01`
      const end = dateString(new Date(lastMonth.getFullYear(), lastMonth.getMonth() + 1, 0))
      return logDate >= start && logDate <= end
    }
    case 'custom': return (!from || logDate >= from) && (!to || logDate <= to)
    default: return true
  }
}

function WorkLogCard({ log, onEdit, onDuplicate, onDelete }: {
  log: WorkLog
  onEdit: (log: WorkLog) => void
  onDuplicate: (log: WorkLog) => void
  onDelete: (id: string) => void
}) {
  return <article className="log-item">
    <div className="log-dot" />
    <div className="log-body">
      <div className="log-title-row">
        <strong>{log.taskTitle}</strong>
        <div className="log-actions">
          <button className="icon-button" title="Edit entry" aria-label={`Edit ${log.taskTitle}`} onClick={() => onEdit(log)}><Pencil size={14} /></button>
          <button className="icon-button" title="Duplicate entry" aria-label={`Duplicate ${log.taskTitle}`} onClick={() => onDuplicate(log)}><Copy size={14} /></button>
          <button className="icon-button" title="Delete entry" aria-label={`Delete ${log.taskTitle}`} onClick={() => onDelete(log.id)}><Trash2 size={15} /></button>
        </div>
      </div>
      <p>{log.description}</p>
      <div className="log-meta">
        <span>{formatDate(log.workDate)}</span>
        {log.startTime ? <span className="log-time">{formatTimeRange(log)}</span> : <span className="category-tag">Start time needed</span>}
        <span className="category-tag">{log.category}</span>
        {log.projectName && <span>{log.projectName}</span>}
      </div>
    </div>
    <div className="log-duration">{formatDuration(log.durationMinutes)}</div>
  </article>
}

export default function App() {
  const { user, loading: authLoading, error: authStateError } = useAuth()
  const [passwordRecovery, setPasswordRecovery] = useState(() => window.location.hash.includes('type=recovery'))
  const [screen, setScreen] = useState<Screen>('dashboard')
  const [form, setForm] = useState<WorkLogForm>(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [logs, setLogs] = useState<WorkLog[]>([])
  const [settings, setSettings] = useState<AppSettings>({ key: 'app-settings', defaultCategory: 'Development' })
  const [loading, setLoading] = useState(true)
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null)
  const [cloudStatus, setCloudStatus] = useState<'checking' | 'connected' | 'offline' | 'error'>('checking')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [dateFilter, setDateFilter] = useState<DateFilter>('all')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [historyView, setHistoryView] = useState<'calendar' | 'list'>('calendar')
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [selectedDate, setSelectedDate] = useState<string | null>(today())
  const [backupPreview, setBackupPreview] = useState<BackupPreview | null>(null)
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge')
  const [restoreMessage, setRestoreMessage] = useState('')
  const [restoreError, setRestoreError] = useState('')
  const [showMigration, setShowMigration] = useState(false)
  const saveAndAddAnother = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const formElement = useRef<HTMLFormElement>(null)

  async function refreshLogs() {
    if (!user) return
    let rows: WorkLog[]
    try {
      rows = await getWorkLogs(user.id)
    } catch (reason) {
      setCloudStatus(navigator.onLine ? 'error' : 'offline')
      throw reason
    }
    setLogs(rows)
    setCloudStatus('connected')
    const savedSettings = await db.settings.get('app-settings')
    if (savedSettings) setSettings(savedSettings)
    else {
      const initialSettings: AppSettings = { key: 'app-settings', defaultCategory: 'Development' }
      await db.settings.put(initialSettings)
      setSettings(initialSettings)
    }
  }

  useEffect(() => {
    let active = true
    if (!user) {
      setLogs([])
      setLoadedUserId(null)
      setCloudStatus('checking')
      setLoading(false)
      setShowMigration(false)
      setCloudStatus('checking')
      return () => { active = false }
    }
    setLoading(true)
    setLoadedUserId(null)
    setLogs([])
    setShowMigration(false)
    setError('')
    void getWorkLogs(user.id).then(async cloudRows => {
      if (!active) return
      setLogs(cloudRows)
      setCloudStatus('connected')
      const [localResult, settingsResult] = await Promise.allSettled([
        db.workLogs.toArray(),
        db.settings.get('app-settings'),
      ])
      if (!active) return
      const localRows = localResult.status === 'fulfilled' ? localResult.value : []
      if (localResult.status === 'rejected') setError('Could not inspect local IndexedDB migration records.')
      if (settingsResult.status === 'fulfilled' && settingsResult.value) {
        setSettings(settingsResult.value)
      } else if (settingsResult.status === 'rejected') {
        setError('Could not read local application settings.')
      } else {
        const initialSettings: AppSettings = { key: 'app-settings', defaultCategory: 'Development' }
        try {
          await db.settings.put(initialSettings)
          if (active) setSettings(initialSettings)
        } catch {
          if (active) setError('Could not initialize local application settings.')
        }
      }
      const marker = `worklog-migration-complete:${user.id}`
      let completed = false
      try {
        completed = localStorage.getItem(marker) === 'true'
      } catch {
        setError('Browser storage is unavailable; local migration may be offered again next time.')
      }
      setShowMigration(localRows.length > 0 && !completed)
      setLoadedUserId(user.id)
    }).catch((reason: unknown) => {
      if (active) {
        setLogs([])
        setLoadedUserId(user.id)
        setCloudStatus(navigator.onLine ? 'error' : 'offline')
        setError(reason instanceof Error ? reason.message : 'Could not load your cloud work logs.')
      }
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [user?.id])

  useEffect(() => {
    if (!user) return
    const handleOffline = () => setCloudStatus('offline')
    const handleOnline = () => {
      setCloudStatus('checking')
      void refreshLogs().then(() => setCloudStatus('connected')).catch((reason: unknown) => {
        setCloudStatus('error')
        setError(reason instanceof Error ? reason.message : 'Could not reconnect to your cloud work logs.')
      })
    }
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [user?.id])

  const totalToday = useMemo(() => logs.filter(log => log.workDate === today()).reduce((sum, log) => sum + log.durationMinutes, 0), [logs])
  const thisWeek = useMemo(() => {
    const weekStart = getWeekStart(today())
    return logs.filter(log => log.workDate >= weekStart && log.workDate <= today()).reduce((sum, log) => sum + log.durationMinutes, 0)
  }, [logs])
  const incompleteLogs = logs.filter(log => !log.startTime)
  const duration = Number(form.hours || 0) * 60 + Number(form.minutes || 0)
  const formDayTotal = logs.filter(log => log.workDate === form.workDate && log.id !== editingId).reduce((sum, log) => sum + log.durationMinutes, 0) + duration
  const calculatedEndTime = useMemo(() => {
    if (!TIME_PATTERN.test(form.startTime) || !Number.isSafeInteger(duration) || duration <= 0) return ''
    const [hours, minutes] = form.startTime.split(':').map(Number)
    const endTotal = hours * 60 + minutes + duration
    const end = `${String(Math.floor((endTotal % 1440) / 60)).padStart(2, '0')}:${String(endTotal % 60).padStart(2, '0')}`
    const offset = Math.floor(endTotal / 1440)
    return `${formatTime(end)}${offset === 1 ? ' · next day' : offset > 1 ? ` · +${offset} days` : ''}`
  }, [form.startTime, duration])

  const filteredLogs = useMemo(() => {
    return searchWorkLogs(logs, search)
      .filter(log => isWithinFilter(log.workDate, dateFilter, customFrom, customTo))
  }, [logs, search, dateFilter, customFrom, customTo])
  const selectedDayLogs = selectedDate
    ? filteredLogs.filter(log => log.workDate === selectedDate)
    : filteredLogs.filter(log => log.workDate.startsWith(`${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, '0')}`))
  const dayTotals = useMemo(() => {
    const totals = new Map<string, { minutes: number; incomplete: number }>()
    for (const log of logs) {
      const day = totals.get(log.workDate) ?? { minutes: 0, incomplete: 0 }
      day.minutes += log.durationMinutes
      if (!log.startTime) day.incomplete++
      totals.set(log.workDate, day)
    }
    return totals
  }, [logs])
  const weekDays = Array.from({ length: 7 }, (_, index) => shiftDate(today(), index - ((new Date(`${today()}T00:00:00`).getDay() + 6) % 7)))
  const weekMax = Math.max(1, ...weekDays.map(day => logs.filter(log => log.workDate === day).reduce((sum, log) => sum + log.durationMinutes, 0)))

  function navigate(next: Screen) {
    setScreen(next)
    setError('')
    setMessage('')
  }

  async function handleSignOut() {
    try {
      await signOut()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign out.')
    }
  }

  async function reviewLocalMigration() {
    if (!user) return
    try {
      const counts = await getMigrationCounts(user.id)
      if (!counts.local) {
        setMessage('No local work logs were found to migrate.')
        return
      }
      setShowMigration(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not inspect local migration data.')
    }
  }

  function openNewForm() {
    setEditingId(null)
    setForm({ ...emptyForm(), category: settings.defaultCategory })
    navigate('add')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    const addAnother = saveAndAddAnother.current
    saveAndAddAnother.current = false
    if (!validDate(form.workDate)) return setError('Please enter a valid work date.')
    if (!TIME_PATTERN.test(form.startTime)) return setError('Please enter a valid start time.')
    if (!form.taskTitle.trim()) return setError('Please enter a task title.')
    if (!form.description.trim()) return setError('Please enter a short description of the work.')
    if (!/^\d+$/.test(form.hours) || !/^\d+$/.test(form.minutes) || Number(form.minutes) > 59) {
      return setError('Enter whole hours and minutes between 0 and 59.')
    }
    if (!Number.isSafeInteger(duration) || duration <= 0) return setError('Duration must be greater than zero.')
    if (!(CATEGORIES as readonly string[]).includes(form.category)) return setError('Please select a valid category.')
    if (!user) return setError('Sign in before saving work logs.')
    const now = new Date().toISOString()
    try {
      if (editingId) {
        const existing = logs.find(log => log.id === editingId)
        if (!existing) return setError('This work log no longer exists. Refresh the page and try again.')
        await updateCloudWorkLog(user.id, {
          ...existing,
          workDate: form.workDate,
          startTime: form.startTime,
          taskTitle: form.taskTitle.trim(),
          description: form.description.trim(),
          durationMinutes: duration,
          category: form.category,
          projectName: form.projectName.trim() || undefined,
          updatedAt: now,
        })
        setMessage('Work log updated.')
      } else {
        const record: WorkLog = {
          id: crypto.randomUUID(),
          workDate: form.workDate,
          startTime: form.startTime,
          taskTitle: form.taskTitle.trim(),
          description: form.description.trim(),
          durationMinutes: duration,
          category: form.category,
          projectName: form.projectName.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        }
        await createWorkLog(user.id, record)
        setMessage(addAnother ? 'Work log saved. Add another activity.' : 'Work log saved to your cloud account.')
      }
      const completedDate = form.workDate
      const completedCategory = form.category
      const completedProject = form.projectName
      setEditingId(null)
      setForm({ ...emptyForm(), workDate: completedDate, category: completedCategory, projectName: completedProject })
      await refreshLogs()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this work log.')
    }
  }

  function editLog(log: WorkLog) {
    setEditingId(log.id)
    setForm({
      workDate: log.workDate,
      startTime: log.startTime ?? '',
      taskTitle: log.taskTitle,
      description: log.description,
      hours: String(Math.floor(log.durationMinutes / 60)),
      minutes: String(log.durationMinutes % 60),
      category: log.category,
      projectName: log.projectName ?? '',
    })
    navigate('add')
  }

  function duplicateLog(log: WorkLog) {
    setEditingId(null)
    setForm({
      workDate: today(),
      startTime: '',
      taskTitle: log.taskTitle,
      description: log.description,
      hours: String(Math.floor(log.durationMinutes / 60)),
      minutes: String(log.durationMinutes % 60),
      category: log.category,
      projectName: log.projectName ?? '',
    })
    setMessage('Review the copied details, choose a start time and work date, then save as a new entry.')
    setError('')
    setScreen('add')
  }

  function cancelForm() {
    setEditingId(null)
    setForm({ ...emptyForm(), category: settings.defaultCategory })
    setError('')
    setMessage('')
    setScreen('dashboard')
  }

  async function deleteLog(id: string) {
    if (!window.confirm('Delete this work log? This cannot be undone.')) return
    if (!user) return setError('Sign in before deleting work logs.')
    try {
      await deleteCloudWorkLog(user.id, id)
      await refreshLogs()
      setMessage('Work log deleted.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this work log.')
    }
  }

  async function saveSettings(category: Category) {
    const nextSettings: AppSettings = { key: 'app-settings', defaultCategory: category }
    try {
      await db.settings.put(nextSettings)
      setSettings(nextSettings)
      setMessage('Settings saved.')
      setError('')
    } catch {
      setError('Could not save settings.')
    }
  }

  async function downloadBackup() {
    try {
      const currentSettings = await db.settings.get('app-settings') ?? settings
      const backup: WorkLogBackup = {
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        applicationVersion: APP_VERSION,
        records: logs,
        settings: {
          defaultCategory: currentSettings.defaultCategory,
          categories: [...CATEGORIES],
          projects: Array.from(new Set(logs.map(log => log.projectName).filter((project): project is string => Boolean(project)))).sort(),
        },
      }
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `WorkLog_Backup_${today()}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      setRestoreMessage('Backup downloaded.')
      setRestoreError('')
    } catch (reason) {
      setRestoreError(reason instanceof Error ? reason.message : 'Could not create a backup.')
    }
  }

  async function inspectBackup(file?: File) {
    setRestoreMessage('')
    setRestoreError('')
    setBackupPreview(null)
    if (!file) return
    try {
      const payload = validateBackup(JSON.parse(await file.text()) as unknown)
      setBackupPreview({ payload, fileName: file.name })
      setRestoreMode('merge')
    } catch (reason) {
      setRestoreError(reason instanceof Error ? reason.message : 'Could not read this backup file.')
    }
  }

  async function restoreBackup(mode: 'merge' | 'replace') {
    if (!backupPreview) return
    if (!user) return setRestoreError('Sign in before restoring work logs.')
    const explanation = mode === 'replace'
      ? `Replace ALL ${logs.length} current work-log records with ${backupPreview.payload.records.length} records from this backup? This permanently removes current entries not present in the backup. This action cannot be undone.`
      : `Merge ${backupPreview.payload.records.length} records from this backup? Existing records with matching UUIDs will be kept and not overwritten.`
    if (!window.confirm(explanation)) return
    try {
      const imported = backupPreview.payload
      let existingIds = new Set<string>()
      if (mode === 'replace') await replaceWorkLogs(imported.records)
      else {
        for (let offset = 0; offset < imported.records.length; offset += 50) {
          const ids = imported.records.slice(offset, offset + 50).map(record => record.id)
          for (const id of await getWorkLogIds(user.id, ids)) existingIds.add(id)
        }
        for (let offset = 0; offset < imported.records.length; offset += 50) {
          await importWorkLogBatch(user.id, imported.records.slice(offset, offset + 50))
        }
      }
      if (mode === 'replace' || !(await db.settings.get('app-settings'))) {
        await db.settings.put({ key: 'app-settings', defaultCategory: imported.settings.defaultCategory })
      }
      setBackupPreview(null)
      if (fileInput.current) fileInput.current.value = ''
      const freshLogs = await getWorkLogs(user.id)
      setLogs(freshLogs)
      const freshIds = new Set(freshLogs.map(log => log.id))
      const added = imported.records.filter(record => freshIds.has(record.id) && !existingIds.has(record.id)).length
      setRestoreMessage(mode === 'replace'
        ? `Restore complete. Replaced cloud data with ${freshLogs.length} work logs.`
        : `Restore complete. Added ${added} work logs; matching UUIDs were kept unchanged.`)
      setRestoreError('')
    } catch (reason) {
      setRestoreError(reason instanceof Error ? reason.message : 'Restore failed. Existing cloud records were not overwritten; retry to continue.')
    }
  }

  const calendarYear = calendarMonth.getFullYear()
  const calendarMonthIndex = calendarMonth.getMonth()
  const monthLabel = calendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const calendarCells: Array<number | null> = [
    ...Array.from({ length: (new Date(calendarYear, calendarMonthIndex, 1).getDay() + 6) % 7 }, () => null),
    ...Array.from({ length: new Date(calendarYear, calendarMonthIndex + 1, 0).getDate() }, (_, index) => index + 1),
  ]

  if (!isSupabaseConfigured) return <main className="auth-page">
    <section className="auth-card">
      <div className="auth-brand"><span className="brand-mark"><Activity size={21} /></span><strong>WorkLog</strong></div>
      <h1>Connect your Supabase project</h1>
      <p className="auth-description">Add the project URL and publishable key to a local <code>.env</code> file, then restart Vite. Existing IndexedDB records have not been changed.</p>
      <div className="alert warning">Required: <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>. See the README for setup steps.</div>
    </section>
  </main>
  if (authLoading) return <main className="auth-page"><section className="auth-card"><div className="empty-state">Restoring your secure session…</div></section></main>
  if (passwordRecovery) return <AuthScreen recovery onRecoveryComplete={() => {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    setPasswordRecovery(false)
  }} />
  if (!user) return <AuthScreen initialError={authStateError} />
  if (loading || loadedUserId !== user.id) return <main className="auth-page"><section className="auth-card"><div className="empty-state">Loading your private cloud workspace…</div></section></main>
  if (showMigration) return <MigrationScreen
    user={user}
    onSkip={() => setShowMigration(false)}
    onComplete={() => {
      localStorage.setItem(`worklog-migration-complete:${user.id}`, 'true')
      setShowMigration(false)
      void refreshLogs().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not refresh cloud work logs.'))
    }}
  />

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Activity size={21} /></div><div><strong>WorkLog</strong><span>PERSONAL TRACKER</span></div></div>
      <div className="nav-label">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">
        {([
          ['dashboard', Home, 'Dashboard'],
          ['add', Plus, 'Add Work Log'],
          ['history', CalendarDays, 'Work Log History'],
          ['settings', SettingsIcon, 'Settings'],
        ] as const).map(([key, Icon, label]) => <button key={key} className={`nav-item ${screen === key ? 'active' : ''}`} onClick={() => key === 'add' ? openNewForm() : navigate(key)}>
          <Icon size={17} />{label}
        </button>)}
      </nav>
      <div className="sidebar-note account-note"><BriefcaseBusiness size={17} /><strong>{user.email}</strong><p>Private cloud workspace</p><button className="account-action" onClick={() => void handleSignOut()}><LogOut size={14} /> Sign out</button></div>
      <div className="sidebar-footer">VERSION {APP_VERSION} · CLOUD MODE</div>
    </aside>

    <main className="main-content">
      <header className="topbar">
        <div><div className="eyebrow">YOUR WORKSPACE / {screen === 'history' ? 'HISTORY' : screen === 'settings' ? 'SETTINGS' : screen === 'add' ? 'DAILY LOG' : 'OVERVIEW'}</div>
          <h1>{screen === 'dashboard' ? 'Dashboard' : screen === 'add' ? (editingId ? 'Edit work log' : 'Add work log') : screen === 'history' ? 'Work log history' : 'Settings'}</h1>
          <p>{screen === 'history' ? 'Browse, search and filter your recorded activities.' : screen === 'settings' ? 'Manage your preferences and personal data backups.' : 'Capture what you worked on. Review and export it later.'}</p>
        </div>
        <div className="topbar-actions"><details className="account-menu"><summary><UserRound size={15} /><span>Account</span></summary><div className="account-menu-popover"><strong>{user.email}</strong><button onClick={() => void handleSignOut()}><LogOut size={14} /> Sign out</button></div></details><div className={`cloud-chip ${cloudStatus}`}><span className="privacy-dot" />{cloudStatus === 'connected' ? 'Cloud connected' : cloudStatus === 'offline' ? 'Offline · changes unavailable' : cloudStatus === 'error' ? 'Cloud unavailable' : 'Checking cloud…'}</div><div className="date-chip"><CalendarDays size={16} />{new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</div></div>
      </header>

      {error && screen !== 'dashboard' && <div className="alert error" role="alert">{error}</div>}
      {screen === 'dashboard' && <>
        <section className="stats-grid dashboard-stats">
          <StatCard icon={<Clock3 size={18} />} color="blue" label="TODAY'S WORK DURATION" value={formatDuration(totalToday)} />
          <StatCard icon={<CalendarDays size={18} />} color="violet" label="THIS WEEK" value={formatDuration(thisWeek)} />
          <StatCard icon={<FileText size={18} />} color="green" label="TOTAL WORK LOGS" value={String(logs.length)} />
          <StatCard icon={<Archive size={18} />} color="amber" label="NEEDS COMPLETION" value={String(incompleteLogs.length)} />
        </section>
        {error && <div className="alert error">{error}</div>}
        <div className="dashboard-grid">
          <section className="panel distribution-panel">
            <div className="panel-heading"><div><h2>Daily working-hour distribution</h2><p>Recorded time from Monday through Sunday this week.</p></div></div>
            <div className="week-chart">{weekDays.map(day => {
              const minutes = logs.filter(log => log.workDate === day).reduce((sum, log) => sum + log.durationMinutes, 0)
              const height = minutes ? Math.max(5, Math.round(minutes / weekMax * 100)) : 0
              return <div className="chart-day" key={day} title={`${formatDate(day)}: ${formatDuration(minutes)}`}>
                <span className="chart-value">{minutes ? formatDuration(minutes) : '—'}</span><div className="chart-track"><div className="chart-bar" style={{ height: `${height}%` }} /></div>
                <span className="chart-label">{formatDate(day, { weekday: 'short' })}</span>
              </div>
            })}</div>
          </section>
          <section className="panel incomplete-panel">
            <div className="panel-heading"><div><h2>Incomplete historical entries</h2><p>Add missing start times to complete these logs.</p></div><span className="entry-count">{incompleteLogs.length}</span></div>
            {incompleteLogs.length ? <div className="recent-list">{incompleteLogs.slice(0, 5).map(log => <WorkLogCard key={log.id} log={log} onEdit={editLog} onDuplicate={duplicateLog} onDelete={id => void deleteLog(id)} />)}</div>
              : <div className="empty-compact"><Check size={16} /> All work logs have a start time.</div>}
          </section>
        </div>
        <section className="panel dashboard-recent">
          <div className="panel-heading"><div><h2>Recent work activities</h2><p>Your latest saved activities.</p></div><button className="text-button" onClick={() => navigate('history')}>View history <ChevronRight size={15} /></button></div>
          {loading ? <div className="empty-state">Loading your work logs…</div> : logs.length
            ? <div className="recent-list">{logs.slice(0, 6).map(log => <WorkLogCard key={log.id} log={log} onEdit={editLog} onDuplicate={duplicateLog} onDelete={id => void deleteLog(id)} />)}</div>
            : <div className="empty-state"><div className="empty-icon"><FileText size={23} /></div><strong>No work logs yet</strong><p>Add your first entry to start tracking your activities.</p><button className="btn-primary" onClick={openNewForm}><Plus size={16} /> Add work log</button></div>}
        </section>
      </>}

      {screen === 'add' && <section className="panel form-panel add-form-panel">
        <div className="panel-heading"><div><h2>{editingId ? 'Edit activity' : 'New activity'}</h2><p>{editingId ? 'Update the details of this work log.' : 'Add a work item to your personal log.'}</p></div><span className="required-note">* Required</span></div>
        <form ref={formElement} onSubmit={event => void handleSubmit(event)}>
          <div className="two-col">
            <div className="field"><label htmlFor="workDate">Work date <b>*</b></label><div className="input-wrap"><CalendarDays size={16} /><input id="workDate" type="date" value={form.workDate} onChange={event => setForm({ ...form, workDate: event.target.value })} required /></div></div>
            <div className="field"><label htmlFor="startTime">Start time <b>*</b></label><div className="input-wrap"><Clock3 size={16} /><input id="startTime" type="time" value={form.startTime} onChange={event => setForm({ ...form, startTime: event.target.value })} required /></div></div>
          </div>
          <div className="field"><label htmlFor="taskTitle">Task title <b>*</b></label><input id="taskTitle" type="text" placeholder="e.g. Implemented customer search API" value={form.taskTitle} onChange={event => setForm({ ...form, taskTitle: event.target.value })} maxLength={120} required /></div>
          <div className="field"><label htmlFor="description">Work description <b>*</b></label><textarea id="description" placeholder="Describe what you worked on, what you completed, or any important outcomes..." rows={4} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} maxLength={2000} required /><div className="field-hint">Keep it clear and detailed enough to use when updating Jira later.</div></div>
          <div className="two-col">
            <div className="field"><label htmlFor="category">Category <b>*</b></label><select id="category" value={form.category} onChange={event => setForm({ ...form, category: event.target.value as Category })}>{CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></div>
            <div className="field"><label>Duration <b>*</b></label><div className="duration-inputs"><div><input aria-label="Hours" type="number" min="0" step="1" value={form.hours} onChange={event => setForm({ ...form, hours: event.target.value })} required /><span>hr</span></div><div><input aria-label="Minutes" type="number" min="0" max="59" step="1" value={form.minutes} onChange={event => setForm({ ...form, minutes: event.target.value })} required /><span>min</span></div></div></div>
          </div>
          <div className="field"><label htmlFor="projectName">Project / workstream <span className="optional">OPTIONAL</span></label><div className="input-wrap"><FolderKanban size={16} /><input id="projectName" type="text" placeholder="e.g. Customer Portal" value={form.projectName} onChange={event => setForm({ ...form, projectName: event.target.value })} maxLength={100} /></div></div>
          {calculatedEndTime && <div className="calculated-time"><Clock3 size={16} /><span>Calculated end time</span><strong>{calculatedEndTime}</strong></div>}
          {formDayTotal > 24 * 60 && <div className="alert warning">Daily recorded duration will exceed 24 hours ({formatDuration(formDayTotal)}). You can still save multiple activities for this date.</div>}
          <div className="daily-preview">Total for {form.workDate ? formatDate(form.workDate) : 'this date'} including this activity: <strong>{formatDuration(formDayTotal)}</strong></div>
          {error && <div className="alert error" role="alert">{error}</div>}
          {message && <div className="alert success" role="status"><Check size={16} />{message}</div>}
          <div className="form-actions">
            <button type="button" className="btn-secondary" onClick={cancelForm}>Cancel</button>
            {!editingId && <button type="button" className="btn-secondary" onClick={() => {
              if (!formElement.current?.reportValidity()) return
              saveAndAddAnother.current = true
              formElement.current.requestSubmit()
            }}>Save &amp; Add Another</button>}
            <button type="submit" className="btn-primary"><Check size={16} />{editingId ? 'Save Work Log' : 'Save Work Log'}</button>
          </div>
        </form>
      </section>}

      {screen === 'history' && <div className="history-layout">
        <section className="panel history-panel">
          <div className="panel-heading history-heading"><div><h2>Activity history</h2><p>Search and filter your work logs.</p></div><div className="view-toggle" role="group" aria-label="History view">
            <button className={historyView === 'calendar' ? 'selected' : ''} onClick={() => setHistoryView('calendar')} aria-label="Calendar view"><CalendarDays size={16} /></button>
            <button className={historyView === 'list' ? 'selected' : ''} onClick={() => setHistoryView('list')} aria-label="List view"><List size={16} /></button>
          </div></div>
          <div className="filter-toolbar">
            <label className="search-box"><Search size={16} /><input type="search" aria-label="Search work logs" placeholder="Search title, description, category, project…" value={search} onChange={event => setSearch(event.target.value)} /></label>
            <select aria-label="Date filter" value={dateFilter} onChange={event => { setDateFilter(event.target.value as DateFilter); setSelectedDate(null) }}>
              <option value="all">All dates</option><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="this-week">This week</option><option value="last-week">Last week</option><option value="this-month">This month</option><option value="last-month">Last month</option><option value="custom">Custom range</option>
            </select>
            {dateFilter === 'custom' && <div className="custom-range"><input type="date" aria-label="Start date" value={customFrom} onChange={event => setCustomFrom(event.target.value)} /><span>to</span><input type="date" aria-label="End date" value={customTo} onChange={event => setCustomTo(event.target.value)} /></div>}
            {(search || dateFilter !== 'all' || customFrom || customTo) && <button className="clear-filters" onClick={() => { setSearch(''); setDateFilter('all'); setCustomFrom(''); setCustomTo(''); setSelectedDate(null) }}>Clear filters <X size={14} /></button>}
          </div>
          {historyView === 'calendar' ? <>
            <div className="calendar-toolbar"><button className="icon-button" aria-label="Previous month" onClick={() => { setCalendarMonth(new Date(calendarYear, calendarMonthIndex - 1, 1)); setSelectedDate(null) }}><ChevronLeft size={18} /></button><strong>{monthLabel}</strong><button className="icon-button" aria-label="Next month" onClick={() => { setCalendarMonth(new Date(calendarYear, calendarMonthIndex + 1, 1)); setSelectedDate(null) }}><ChevronRight size={18} /></button></div>
            <div className="calendar-grid" role="grid" aria-label={`${monthLabel} work log calendar`}>
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <div className="calendar-weekday" key={day}>{day}</div>)}
              {calendarCells.map((day, index) => {
                if (!day) return <div className="calendar-day empty" key={`empty-${index}`} />
                const date = `${calendarYear}-${String(calendarMonthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
                const summary = dayTotals.get(date)
                const matching = filteredLogs.some(log => log.workDate === date)
                return <button key={date} className={`calendar-day ${summary ? 'has-logs' : ''} ${selectedDate === date ? 'selected' : ''} ${date === today() ? 'today' : ''}`} onClick={() => setSelectedDate(date)} aria-label={`${formatDate(date)}${summary ? `, ${formatDuration(summary.minutes)} recorded${summary.incomplete ? `, ${summary.incomplete} incomplete` : ''}` : ', no work logs'}`}>
                  <span className="calendar-day-number">{day}</span>{summary && <span className="calendar-total">{formatDuration(summary.minutes)}</span>}
                  {summary?.incomplete ? <span className="calendar-incomplete" title={`${summary.incomplete} incomplete entries`}>{summary.incomplete} incomplete</span> : null}
                  {summary && !matching && search && <span className="calendar-filtered" title="No entries match the current search" />}
                </button>
              })}
            </div>
            <div className="calendar-legend"><span><i className="legend-dot has" /> Has work logs</span><span><i className="legend-dot incomplete" /> Needs completion</span></div>
            <div className="selected-day-heading"><div><h3>{selectedDate ? formatDate(selectedDate) : monthLabel}</h3><span>{selectedDayLogs.length} {selectedDayLogs.length === 1 ? 'entry' : 'entries'}</span></div>{selectedDate && <button className="text-button" onClick={() => setSelectedDate(null)}>Clear selected day</button>}</div>
            {selectedDayLogs.length ? <div className="recent-list">{selectedDayLogs.map(log => <WorkLogCard key={log.id} log={log} onEdit={editLog} onDuplicate={duplicateLog} onDelete={id => void deleteLog(id)} />)}</div> : <div className="empty-compact">No matching work logs for this day.</div>}
          </> : <div className="history-list">
            <div className="history-result-count">{filteredLogs.length} matching {filteredLogs.length === 1 ? 'entry' : 'entries'}</div>
            {filteredLogs.length ? <div className="recent-list">{filteredLogs.map(log => <WorkLogCard key={log.id} log={log} onEdit={editLog} onDuplicate={duplicateLog} onDelete={id => void deleteLog(id)} />)}</div> : <div className="empty-compact">No work logs match your search and date filters.</div>}
          </div>}
        </section>
      </div>}

      {screen === 'settings' && <div className="settings-layout">
        <section className="panel settings-panel">
          <div className="panel-heading"><div><h2>Preferences</h2><p>Set a default category for new work logs.</p></div></div>
          <div className="settings-row"><div><strong>Default category</strong><p>Preselected when you start a new work log.</p></div><select aria-label="Default category" value={settings.defaultCategory} onChange={event => void saveSettings(event.target.value as Category)}>{CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></div>
          <div className="settings-row"><div><strong>Categories</strong><p>Available categories in your work log form.</p></div><div className="settings-chips">{CATEGORIES.map(category => <span className="category-tag" key={category}>{category}</span>)}</div></div>
          <div className="settings-row"><div><strong>Projects / workstreams</strong><p>Projects currently used in your saved entries.</p></div><div className="settings-chips">{Array.from(new Set(logs.map(log => log.projectName).filter((project): project is string => Boolean(project)))).sort().map(project => <span className="category-tag" key={project}>{project}</span>)}{!logs.some(log => log.projectName) && <span className="settings-muted">No project names saved yet.</span>}</div></div>
          <div className="settings-row"><div><strong>Local data migration</strong><p>Review and retry transferring work logs stored in this browser.</p></div><button className="btn-secondary" onClick={() => void reviewLocalMigration()}><Upload size={15} /> Review local records</button></div>
        </section>
        <section className="panel settings-panel backup-panel">
          <div className="panel-heading"><div><h2>Data backup and restore</h2><p>Back up your local work logs or restore from a JSON backup.</p></div></div>
          <div className="backup-actions"><button className="btn-primary" onClick={() => void downloadBackup()}><Download size={16} /> Download Backup</button><button className="btn-secondary" onClick={() => fileInput.current?.click()}><Upload size={16} /> Import Backup</button>
            <input ref={fileInput} type="file" accept=".json,application/json" className="visually-hidden" aria-label="Import backup file" onChange={event => void inspectBackup(event.target.files?.[0])} />
          </div>
          <p className="backup-note">Backups include your cloud work logs, default category, categories and project names. Merge keeps matching UUIDs unchanged; replace swaps your cloud records.</p>
          {backupPreview && <div className="backup-preview">
            <strong>Backup ready to restore</strong><span>{backupPreview.fileName} · {backupPreview.payload.records.length} records</span>
            <label className="restore-mode"><input type="radio" name="restoreMode" checked={restoreMode === 'merge'} onChange={() => setRestoreMode('merge')} /> Merge — add records, keeping matching UUIDs unchanged</label>
            <label className="restore-mode"><input type="radio" name="restoreMode" checked={restoreMode === 'replace'} onChange={() => setRestoreMode('replace')} /> Replace — remove current records and use the backup instead</label>
            {restoreMode === 'replace' && <div className="alert warning">Replace permanently removes all {logs.length} current work logs that are not in the selected backup. This cannot be undone. Download a backup first if you may need the current data.</div>}
            <div className="form-actions"><button className="btn-secondary" onClick={() => { setBackupPreview(null); if (fileInput.current) fileInput.current.value = '' }}>Cancel</button><button className={restoreMode === 'replace' ? 'btn-danger' : 'btn-primary'} onClick={() => void restoreBackup(restoreMode)}>Restore {restoreMode === 'replace' ? 'and Replace' : 'and Merge'}</button></div>
          </div>}
          {restoreMessage && <div className="alert success" role="status"><Check size={16} />{restoreMessage}</div>}
          {restoreError && <div className="alert error" role="alert">{restoreError}</div>}
        </section>
        <section className="panel settings-panel privacy-panel"><div className="panel-heading"><div><h2>Privacy</h2><p>WorkLog Tracker works independently from Jira.</p></div></div><p>Your work logs are stored in your authenticated Supabase account and protected by database row-level security. No Jira authentication, issue IDs or Jira API connection are required. IndexedDB records are retained as a migration source.</p><span className="settings-muted">Application version {APP_VERSION} · Cloud mode</span></section>
      </div>}
      <footer className="privacy-footer"><span><span className="privacy-dot" /> Cloud data · synced for {user.email}</span><span>WorkLog Tracker · Personal workspace</span></footer>
    </main>
  </div>
}

function StatCard({ icon, color, label, value }: { icon: ReactNode; color: string; label: string; value: string }) {
  return <div className="stat-card"><div className={`stat-icon ${color}`}>{icon}</div><div><span>{label}</span><strong>{value}</strong></div></div>
}
