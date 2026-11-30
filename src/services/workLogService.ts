import { supabase } from '../lib/supabase'
import type { WorkLog } from '../types'

interface WorkLogRow {
  id: string
  user_id: string
  work_date: string
  start_time: string | null
  duration_minutes: number
  task_title: string
  description: string
  category: WorkLog['category']
  project_name: string | null
  created_at: string
  updated_at: string
}

type WorkLogInput = Omit<WorkLog, 'createdAt' | 'updatedAt'> & {
  createdAt?: string
  updatedAt?: string
}

const PAGE_SIZE = 500

function getClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function fromRow(row: WorkLogRow): WorkLog {
  return {
    id: row.id,
    workDate: row.work_date,
    startTime: row.start_time?.slice(0, 5) ?? undefined,
    durationMinutes: row.duration_minutes,
    taskTitle: row.task_title,
    description: row.description,
    category: row.category,
    projectName: row.project_name ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toRow(userId: string, log: WorkLogInput) {
  return {
    id: log.id,
    user_id: userId,
    work_date: log.workDate,
    start_time: log.startTime ? `${log.startTime}:00` : null,
    duration_minutes: log.durationMinutes,
    task_title: log.taskTitle,
    description: log.description,
    category: log.category,
    project_name: log.projectName ?? null,
    ...(log.createdAt ? { created_at: log.createdAt } : {}),
    ...(log.updatedAt ? { updated_at: log.updatedAt } : {}),
  }
}

function throwDatabaseError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

export async function getWorkLogs(userId: string): Promise<WorkLog[]> {
  const logs: WorkLog[] = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await getClient()
      .from('work_logs')
      .select('*')
      .eq('user_id', userId)
      .order('work_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)
    throwDatabaseError(error)
    const rows = (data ?? []) as WorkLogRow[]
    logs.push(...rows.map(fromRow))
    if (rows.length < PAGE_SIZE) return logs
  }
}

export async function getWorkLogsByDate(userId: string, date: string): Promise<WorkLog[]> {
  const logs: WorkLog[] = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await getClient()
      .from('work_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('work_date', date)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)
    throwDatabaseError(error)
    const rows = (data ?? []) as WorkLogRow[]
    logs.push(...rows.map(fromRow))
    if (rows.length < PAGE_SIZE) return logs
  }
}

export async function createWorkLog(userId: string, log: WorkLogInput): Promise<void> {
  const { error } = await getClient().from('work_logs').insert(toRow(userId, log))
  throwDatabaseError(error)
}

export async function updateWorkLog(userId: string, log: WorkLog): Promise<void> {
  const { data, error } = await getClient()
    .from('work_logs')
    .update({
      work_date: log.workDate,
      start_time: log.startTime ? `${log.startTime}:00` : null,
      duration_minutes: log.durationMinutes,
      task_title: log.taskTitle,
      description: log.description,
      category: log.category,
      project_name: log.projectName ?? null,
    })
    .eq('id', log.id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  throwDatabaseError(error)
  if (!data) throw new Error('This work log is no longer available in your account.')
}

export async function deleteWorkLog(userId: string, id: string): Promise<void> {
  const { data, error } = await getClient()
    .from('work_logs')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  throwDatabaseError(error)
  if (!data) throw new Error('This work log is no longer available in your account.')
}

export async function duplicateWorkLog(userId: string, source: WorkLog, workDate: string): Promise<WorkLog> {
  const now = new Date().toISOString()
  const duplicate: WorkLog = { ...source, id: crypto.randomUUID(), workDate, startTime: undefined, createdAt: now, updatedAt: now }
  await createWorkLog(userId, duplicate)
  return duplicate
}

export function searchWorkLogs(logs: WorkLog[], query: string): WorkLog[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return logs
  return logs.filter(log => [log.taskTitle, log.description, log.category, log.projectName ?? '']
    .some(value => value.toLocaleLowerCase().includes(needle)))
}

export function getWorkLogSummary(logs: WorkLog[], date: string) {
  const selected = logs.filter(log => log.workDate === date)
  return { count: selected.length, durationMinutes: selected.reduce((total, log) => total + log.durationMinutes, 0) }
}

export async function getWorkLogIds(userId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const { data, error } = await getClient().from('work_logs').select('id').eq('user_id', userId).in('id', ids)
  throwDatabaseError(error)
  return new Set((data ?? []).map(row => row.id))
}

export async function importWorkLogBatch(userId: string, logs: WorkLog[]): Promise<void> {
  if (!logs.length) return
  const { error } = await getClient()
    .from('work_logs')
    .upsert(logs.map(log => toRow(userId, log)), { onConflict: 'id', ignoreDuplicates: true })
  throwDatabaseError(error)
}

export async function replaceWorkLogs(logs: WorkLog[]): Promise<void> {
  const { error } = await getClient().rpc('replace_work_logs', {
    records: logs.map(log => ({
      id: log.id,
      workDate: log.workDate,
      startTime: log.startTime ?? null,
      durationMinutes: log.durationMinutes,
      taskTitle: log.taskTitle,
      description: log.description,
      category: log.category,
      projectName: log.projectName ?? null,
      createdAt: log.createdAt,
      updatedAt: log.updatedAt,
    })),
  })
  throwDatabaseError(error)
}
