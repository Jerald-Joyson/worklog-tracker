export const CATEGORIES = ['Development', 'Testing', 'Bug fixing', 'Code review', 'Meeting', 'Research', 'Documentation', 'Other'] as const
export type Category = typeof CATEGORIES[number]

export interface WorkLog {
  id: string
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

export interface AppSettings {
  key: 'app-settings'
  defaultCategory: Category
}

export interface WorkLogBackup {
  formatVersion: 1
  exportedAt: string
  applicationVersion: string
  records: WorkLog[]
  settings: {
    defaultCategory: Category
    categories: Category[]
    projects: string[]
  }
}
