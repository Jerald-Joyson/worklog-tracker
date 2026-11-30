import Dexie, { type Table } from 'dexie'
import type { AppSettings, Category, WorkLog } from './types'

interface LegacyWorkLog {
  id: number
  workDate: string
  startTime?: string
  taskTitle: string
  description: string
  durationMinutes: number
  category: Category
  projectName?: string
  createdAt: string
  updatedAt: string
}

function migrateLegacyLog(log: LegacyWorkLog): WorkLog {
  return {
    id: crypto.randomUUID(),
    workDate: log.workDate,
    startTime: log.startTime,
    taskTitle: log.taskTitle,
    description: log.description,
    durationMinutes: log.durationMinutes,
    category: log.category,
    projectName: log.projectName,
    createdAt: log.createdAt,
    updatedAt: log.updatedAt,
  }
}

class WorkLogDatabase extends Dexie {
  workLogs!: Table<WorkLog, string>
  workLogsV2!: Table<WorkLog, string>
  settings!: Table<AppSettings, string>

  constructor() {
    super('WorkLogTrackerDB')
    this.version(1).stores({
      workLogs: '++id, workDate, category, projectName, createdAt'
    })
    this.version(2)
      .stores({
        workLogs: '++id, workDate, category, projectName, createdAt',
        workLogsV2: 'id, workDate, category, projectName, createdAt, startTime'
      })
      .upgrade(async transaction => {
        const oldLogs = await transaction.table('workLogs').toArray() as LegacyWorkLog[]
        await transaction.table('workLogsV2').bulkAdd(oldLogs.map(migrateLegacyLog))
      })
    this.version(3).stores({
      workLogs: null,
      workLogsV2: 'id, workDate, category, projectName, createdAt, startTime'
    })
    this.version(4)
      .stores({
        workLogs: 'id, workDate, category, projectName, createdAt, startTime',
        workLogsV2: null
      })
      .upgrade(async transaction => {
        const migratedLogs = await transaction.table('workLogsV2').toArray() as WorkLog[]
        await transaction.table('workLogs').bulkAdd(migratedLogs)
      })
    this.version(5).stores({
      workLogs: 'id, workDate, category, projectName, createdAt, startTime',
      settings: 'key'
    })
  }
}

export const db = new WorkLogDatabase()
