import { db } from '../db'
import type { WorkLog } from '../types'
import { getWorkLogIds, getWorkLogs, importWorkLogBatch } from './workLogService'

const BATCH_SIZE = 50

export interface MigrationResult {
  migrated: number
  alreadyExisting: number
  failed: number
}

export async function getMigrationCounts(userId: string) {
  const [localRecords, cloudRecords] = await Promise.all([
    db.workLogs.toArray(),
    getWorkLogs(userId),
  ])
  const cloudIds = new Set(cloudRecords.map(record => record.id))
  return {
    local: localRecords.length,
    cloud: cloudRecords.length,
    ready: localRecords.filter(record => !cloudIds.has(record.id)).length,
  }
}

export async function migrateLocalWorkLogs(
  userId: string,
  localRecords: WorkLog[],
  onProgress?: (completed: number, total: number) => void,
): Promise<MigrationResult> {
  let migrated = 0
  let alreadyExisting = 0
  let failed = 0

  for (let offset = 0; offset < localRecords.length; offset += BATCH_SIZE) {
    const batch = localRecords.slice(offset, offset + BATCH_SIZE)
    let before: Set<string>
    try {
      before = await getWorkLogIds(userId, batch.map(record => record.id))
      alreadyExisting += before.size
    } catch {
      failed += batch.length
      onProgress?.(Math.min(offset + batch.length, localRecords.length), localRecords.length)
      continue
    }

    const pending = batch.filter(record => !before.has(record.id))
    try {
      await importWorkLogBatch(userId, pending)
    } catch {
      // Re-query below to distinguish records saved before a partial network failure.
    }

    try {
      const after = await getWorkLogIds(userId, batch.map(record => record.id))
      migrated += [...after].filter(id => !before.has(id)).length
      failed += batch.length - after.size
    } catch {
      failed += pending.length
    }
    onProgress?.(Math.min(offset + batch.length, localRecords.length), localRecords.length)
  }

  return { migrated, alreadyExisting, failed }
}
