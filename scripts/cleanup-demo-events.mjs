import { copyFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { db, transaction } from '../src/store.mjs'

function backupDatabaseIfFile() {
  const dbPath = process.env.CLUB_DB || fileURLToPath(new URL('../data/club.sqlite', import.meta.url))
  if (dbPath === ':memory:' || !existsSync(dbPath)) return null
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = `${dbPath}.demo-cleanup-${stamp}.bak`
  copyFileSync(dbPath, backupPath)
  return backupPath
}

const demoRows = db.prepare('SELECT id, title FROM events WHERE is_demo = 1').all()
if (!demoRows.length) {
  console.log('No demo events found (nothing removed).')
} else {
  const backup = backupDatabaseIfFile()
  if (backup) console.log(`Backup created: ${backup}`)

  const deleteIssues = db.prepare('DELETE FROM volunteer_issues WHERE event_id = ?')
  const deleteVolTasks = db.prepare('DELETE FROM volunteer_tasks WHERE event_id = ?')
  const deleteVols = db.prepare('DELETE FROM event_volunteers WHERE event_id = ?')
  const deleteApps = db.prepare('DELETE FROM volunteer_applications WHERE event_id = ?')
  const deleteRegs = db.prepare('DELETE FROM event_registrations WHERE event_id = ?')
  const deleteOrgs = db.prepare('DELETE FROM event_organizers WHERE event_id = ?')
  const deleteActivity = db.prepare('DELETE FROM activity WHERE task_id IN (SELECT id FROM tasks WHERE event_id = ?)')
  const deleteTasks = db.prepare('DELETE FROM tasks WHERE event_id = ?')
  const deleteEvent = db.prepare('DELETE FROM events WHERE id = ? AND is_demo = 1')

  transaction(() => {
    for (const row of demoRows) {
      deleteIssues.run(row.id)
      deleteVolTasks.run(row.id)
      deleteVols.run(row.id)
      deleteApps.run(row.id)
      deleteRegs.run(row.id)
      deleteOrgs.run(row.id)
      deleteActivity.run(row.id)
      deleteTasks.run(row.id)
      deleteEvent.run(row.id)
    }
  })

  console.log(`Demo cleanup complete: removed ${demoRows.length} demo event(s) and their demo-only child records. Real events and accounts untouched.`)
}
