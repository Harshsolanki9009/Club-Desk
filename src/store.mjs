import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export class PlannerError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const dataDirectory = new URL('../data/', import.meta.url)
mkdirSync(dataDirectory, { recursive: true })
const databasePath = process.env.CLUB_DB || fileURLToPath(new URL('club.sqlite', dataDirectory))
export const db = new DatabaseSync(databasePath)
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, goal TEXT NOT NULL, day TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, responsibility TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
    title TEXT NOT NULL, owner_id TEXT REFERENCES people(id), due TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('open','blocked','submitted','approved')),
    essential INTEGER NOT NULL CHECK(essential IN (0,1)), note TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
    member_id TEXT NOT NULL REFERENCES people(id), action TEXT NOT NULL,
    note TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY, applied_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tasks_by_event ON tasks(event_id);
  CREATE INDEX IF NOT EXISTS activity_by_task ON activity(task_id);
`)

export function transaction(work) {
  db.exec('BEGIN')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function immediateTransaction(work) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/** Adds a missing column safely using PRAGMA table_info inspection. */
export function ensureColumn(table, column, definition) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(table) || !/^[a-z_][a-z0-9_]*$/i.test(column)) {
    throw new Error('Invalid identifier in schema migration.')
  }
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!columns.some(entry => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
    return true
  }
  return false
}

if (!db.prepare('SELECT 1 FROM events LIMIT 1').get()) {
  const fixture = process.env.CLUB_FIXTURE || new URL('../fixtures/club.json', import.meta.url)
  const { people, events } = JSON.parse(readFileSync(fixture, 'utf8'))
  const insertEvent = db.prepare('INSERT INTO events (id, title, goal, day) VALUES (?,?,?,?)')
  const insertPerson = db.prepare('INSERT INTO people (id, name, role, responsibility) VALUES (?,?,?,?)')
  const insertTask = db.prepare('INSERT INTO tasks (id, event_id, title, owner_id, due, status, essential, note) VALUES (?,?,?,?,?,?,?,?)')
  const insertActivity = db.prepare('INSERT INTO activity (task_id, member_id, action, note, created_at) VALUES (?,?,?,?,?)')
  transaction(() => {
    for (const person of people) {
      insertPerson.run(person.id, person.name, person.role, person.responsibility)
    }
    for (const event of events) {
      insertEvent.run(event.id, event.title, event.goal, event.day)
      for (const task of event.tasks) {
        insertTask.run(task.id, event.id, task.title, task.ownerId, task.due, task.status, Number(task.essential), task.note)
        if (task.ownerId && task.note) {
          const recordedAt = task.id === 'build-day-01' ? '2026-12-16T18:45:00.000Z' : '2026-12-16T10:00:00+05:30'
          insertActivity.run(task.id, task.ownerId, 'imported', task.note, recordedAt)
        }
      }
    }
  })
}

// Older copies of the board had a lead but no secretary account.
db.prepare("INSERT OR IGNORE INTO people (id, name, role, responsibility) VALUES ('riya', 'Riya', 'Secretary', 'Coordinates the club calendar and follows up on decisions.')").run()

transaction(() => {
  ensureColumn('people', 'system_role', "TEXT NOT NULL DEFAULT 'student' CHECK(system_role IN ('student','organizer','admin'))")
  ensureColumn('people', 'department', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('people', 'year_label', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('people', 'skills', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('people', 'active', 'INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))')
  db.exec('CREATE INDEX IF NOT EXISTS people_by_system_role ON people(system_role)')

  const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get('phase2_user_roles')
  if (!applied) {
    db.prepare("UPDATE people SET system_role = 'organizer' WHERE role IN ('Secretary', 'Event lead') AND system_role = 'student'").run()
    db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run('phase2_user_roles', new Date().toISOString())
  }

  ensureColumn('events', 'status', "TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft','published','archived'))")
  ensureColumn('events', 'category', "TEXT NOT NULL DEFAULT 'General'")
  ensureColumn('events', 'venue', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('events', 'start_time', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('events', 'end_time', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('events', 'capacity', 'INTEGER NOT NULL DEFAULT 50 CHECK(capacity >= 0)')
  ensureColumn('events', 'registration_deadline', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('events', 'created_at', "TEXT NOT NULL DEFAULT ''")
  db.exec(`
    CREATE INDEX IF NOT EXISTS events_by_status ON events(status);
    CREATE TABLE IF NOT EXISTS event_registrations (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id),
      student_id TEXT NOT NULL REFERENCES people(id),
      registered_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('registered','cancelled')),
      cancelled_at TEXT NOT NULL DEFAULT '',
      UNIQUE(event_id, student_id)
    );
    CREATE INDEX IF NOT EXISTS registrations_by_event ON event_registrations(event_id, status);
    CREATE INDEX IF NOT EXISTS registrations_by_student ON event_registrations(student_id, status);
  `)

  const phase3Applied = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get('phase3_events_portal')
  if (!phase3Applied) {
    const now = new Date().toISOString()
    db.prepare("UPDATE events SET category = 'Hackathon', venue = 'Seminar Hall B, Acropolis', start_time = '09:00', end_time = '17:00', capacity = 60, registration_deadline = '2026-12-24' WHERE id = 'build-day' AND venue = ''").run()
    db.prepare("UPDATE events SET category = 'Workshop', venue = 'Design Lab 2, Acropolis', start_time = '14:00', end_time = '16:30', capacity = 40, registration_deadline = '2026-12-28' WHERE id = 'canva' AND venue = ''").run()
    db.prepare("UPDATE events SET category = 'Showcase', venue = 'Acropolis Main Auditorium', start_time = '10:00', end_time = '16:00', capacity = 120, registration_deadline = '2027-01-20' WHERE id = 'showcase' AND venue = ''").run()
    db.prepare("UPDATE events SET created_at = ? WHERE created_at = ''").run(now)
    db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run('phase3_events_portal', now)
  }

  ensureColumn('events', 'organizer_id', 'TEXT REFERENCES people(id)')
  ensureColumn('events', 'volunteer_target', 'INTEGER NOT NULL DEFAULT 0 CHECK(volunteer_target >= 0)')
  ensureColumn(
    'events',
    'volunteer_roles',
    `TEXT NOT NULL DEFAULT '["Registration Desk","Technical Team","Decoration","Hospitality","Documentation","Stage Management","Media and Photography"]'`
  )
  ensureColumn('events', 'cover_image', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('events', 'is_demo', 'INTEGER NOT NULL DEFAULT 0 CHECK(is_demo IN (0,1))')

  db.exec(`
    CREATE TABLE IF NOT EXISTS event_organizers (
      event_id TEXT NOT NULL REFERENCES events(id),
      person_id TEXT NOT NULL REFERENCES people(id),
      role_label TEXT NOT NULL DEFAULT 'Organizer',
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (event_id, person_id)
    );
    CREATE TABLE IF NOT EXISTS volunteer_applications (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id),
      student_id TEXT NOT NULL REFERENCES people(id),
      preferred_role TEXT NOT NULL,
      skills TEXT NOT NULL DEFAULT '',
      availability TEXT NOT NULL DEFAULT '',
      motivation TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','withdrawn')),
      decision_note TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT REFERENCES people(id),
      reviewed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vol_apps_by_event ON volunteer_applications(event_id, status);
    CREATE INDEX IF NOT EXISTS vol_apps_by_student ON volunteer_applications(student_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS vol_apps_active_unique
      ON volunteer_applications(event_id, student_id)
      WHERE status IN ('pending', 'approved');

    CREATE TABLE IF NOT EXISTS event_volunteers (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id),
      student_id TEXT NOT NULL REFERENCES people(id),
      assigned_role TEXT NOT NULL DEFAULT '',
      shift_time TEXT NOT NULL DEFAULT '',
      assignment_note TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL CHECK(source IN ('application','manual')),
      application_id TEXT REFERENCES volunteer_applications(id),
      status TEXT NOT NULL CHECK(status IN ('active','removed')),
      added_by TEXT REFERENCES people(id),
      removal_reason TEXT NOT NULL DEFAULT '',
      removed_by TEXT REFERENCES people(id),
      removed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS event_vols_by_event ON event_volunteers(event_id, status);
    CREATE INDEX IF NOT EXISTS event_vols_by_student ON event_volunteers(student_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS event_vols_active_unique
      ON event_volunteers(event_id, student_id)
      WHERE status = 'active';

    CREATE TABLE IF NOT EXISTS volunteer_tasks (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id),
      student_id TEXT NOT NULL REFERENCES people(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      due TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('open','in_progress','completed','blocked')),
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT REFERENCES people(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vol_tasks_by_event ON volunteer_tasks(event_id, status);
    CREATE INDEX IF NOT EXISTS vol_tasks_by_student ON volunteer_tasks(student_id, status);

    CREATE TABLE IF NOT EXISTS volunteer_issues (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id),
      reporter_id TEXT NOT NULL REFERENCES people(id),
      category TEXT NOT NULL CHECK(category IN ('absence','role_change','task_delay','withdrawal','coordination','shortage','other')),
      description TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high','urgent')),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','under_review','resolved')),
      resolution_note TEXT NOT NULL DEFAULT '',
      assigned_organizer_id TEXT REFERENCES people(id),
      resolved_by TEXT REFERENCES people(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS vol_issues_by_event ON volunteer_issues(event_id, status);
    CREATE INDEX IF NOT EXISTS vol_issues_by_reporter ON volunteer_issues(reporter_id);
  `)

  const phase4Applied = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get('phase4_volunteer_ops')
  if (!phase4Applied) {
    const now = new Date().toISOString()
    const organizers = db.prepare("SELECT id FROM people WHERE system_role = 'organizer'").all()
    const existingEvents = db.prepare('SELECT id FROM events').all()
    const insertEventOrg = db.prepare('INSERT OR IGNORE INTO event_organizers (event_id, person_id, role_label, assigned_at) VALUES (?, ?, ?, ?)')
    for (const ev of existingEvents) {
      for (const org of organizers) {
        insertEventOrg.run(ev.id, org.id, 'Event Organizer', now)
      }
    }
    db.prepare("UPDATE events SET volunteer_target = 10 WHERE id = 'build-day' AND volunteer_target = 0").run()
    db.prepare("UPDATE events SET volunteer_target = 4 WHERE id = 'canva' AND volunteer_target = 0").run()
    db.prepare("UPDATE events SET volunteer_target = 12 WHERE id = 'showcase' AND volunteer_target = 0").run()
    db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run('phase4_volunteer_ops', now)
  }

  const phase7Applied = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get('phase7_event_covers')
  if (!phase7Applied) {
    const now = new Date().toISOString()
    db.prepare("UPDATE events SET cover_image = '/assets/event-hackathon.jpg' WHERE id = 'build-day' AND cover_image = ''").run()
    db.prepare("UPDATE events SET cover_image = '/assets/event-workshop.jpg' WHERE id = 'canva' AND cover_image = ''").run()
    db.prepare("UPDATE events SET cover_image = '/assets/campus-societies.jpg' WHERE id = 'showcase' AND cover_image = ''").run()
    db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run('phase7_event_covers', now)
  }
})
