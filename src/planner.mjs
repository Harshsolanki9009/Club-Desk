import { randomUUID } from 'node:crypto'
import { db, immediateTransaction, PlannerError, transaction } from './store.mjs'
import { isEventOrganizer, isOrganizer, requireActiveActor, requireEventOrganizer, requireOrganizer, requireSystemRole } from './auth.mjs'

export { PlannerError }

export const EVENT_STATUSES = Object.freeze(['draft', 'published', 'archived'])
export const manages = actor => isOrganizer(actor)
const taskById = db.prepare('SELECT * FROM tasks WHERE id = ?')
const eventById = db.prepare('SELECT * FROM events WHERE id = ?')

export function listEvents(actor = null) {
  return db.prepare(`
    SELECT events.*,
           (SELECT COUNT(*) FROM tasks WHERE tasks.event_id = events.id) AS task_count,
           (SELECT COUNT(*) FROM event_registrations WHERE event_registrations.event_id = events.id AND event_registrations.status = 'registered') AS registered_count
    FROM events
    ORDER BY events.day, events.title
  `).all().map(ev => ({
    ...ev,
    can_manage_event: actor ? isEventOrganizer(ev.id, actor) : false
  }))
}

export function buildProgress(tasks) {
  const counted = tasks.filter(task => ['submitted', 'approved'].includes(task.status)).length
  return tasks.length ? Math.round(counted / tasks.length * 100) : 0
}

export function getEvent(id, actor = null) {
  const event = eventById.get(id)
  if (!event) throw new PlannerError(404, 'Event not found.')
  const registeredCount = db.prepare("SELECT COUNT(*) AS count FROM event_registrations WHERE event_id = ? AND status = 'registered'").get(id).count
  const enrichedEvent = {
    ...event,
    registered_count: registeredCount,
    available_seats: Math.max(0, Number(event.capacity || 0) - registeredCount),
    can_manage_event: actor ? isEventOrganizer(id, actor) : false
  }
  const people = db.prepare('SELECT * FROM people ORDER BY name').all()
  const tasks = db.prepare('SELECT * FROM tasks WHERE event_id = ? ORDER BY due, title').all(id)
  const activity = db.prepare(`
    SELECT activity.*, people.name, tasks.title FROM activity
    JOIN people ON people.id = activity.member_id JOIN tasks ON tasks.id = activity.task_id
    WHERE tasks.event_id = ? ORDER BY activity.id DESC
  `).all(id)
  const progress = buildProgress(tasks)
  const status = progress >= 90 ? 'Ready' : 'In planning'
  return { event: enrichedEvent, people, tasks, activity, progress, status }
}

function requireManager(actor) {
  requireOrganizer(actor)
}

function requiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new PlannerError(400, label + ' must be 1–' + max + ' characters.')
  }
  return value.trim()
}

function optionalText(value, label, max, fallback = '') {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value !== 'string') throw new PlannerError(400, label + ' must be text.')
  const trimmed = value.trim()
  if (trimmed.length > max) throw new PlannerError(400, label + ' must be at most ' + max + ' characters.')
  return trimmed || fallback
}

function dayValue(day, label = 'date') {
  const date = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day)
  if (!date || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== day) {
    throw new PlannerError(400, 'Enter a valid ' + label + '.')
  }
  return day
}

function timeValue(value, label) {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) {
    throw new PlannerError(400, label + ' must use HH:MM format.')
  }
  return value.trim()
}

function capacityValue(value, fallback = 50) {
  if (value === undefined || value === null || value === '') return fallback
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(num) || num < 0 || num > 100000) {
    throw new PlannerError(400, 'Capacity must be a whole number from 0 to 100000.')
  }
  return num
}

function eventStatusValue(value, fallback = 'draft') {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value !== 'string' || !EVENT_STATUSES.includes(value)) {
    throw new PlannerError(400, 'Choose a valid event status (draft, published, or archived).')
  }
  return value
}

function deadlineValue(value, eventDay) {
  if (value === undefined || value === null || value === '') return ''
  const valid = dayValue(value, 'registration deadline')
  if (valid > eventDay) {
    throw new PlannerError(400, 'Registration deadline cannot be after the event date.')
  }
  return valid
}

function isDeadlinePassed(event, now = new Date()) {
  const today = now.toLocaleDateString('en-CA')
  if (event.day < today) return true
  const deadline = event.registration_deadline || event.day
  if (!deadline) return false
  if (deadline.includes('T')) {
    const parsed = Date.parse(deadline)
    return !Number.isNaN(parsed) && parsed < now.getTime()
  }
  return deadline < today
}

function coverImageValue(value, fallback = '') {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value !== 'string') throw new PlannerError(400, 'Cover image must be a local asset path.')
  const trimmed = value.trim()
  if (!trimmed) return fallback
  if (!/^\/assets\/[a-z0-9._-]+$/i.test(trimmed)) {
    throw new PlannerError(400, 'Cover image must reference /assets/<filename>.')
  }
  return trimmed
}

function formatPublicEvent(row, registeredCount, myReg) {
  const activeCount = Number(registeredCount || 0)
  const capacity = Number(row.capacity || 0)
  const availableSeats = Math.max(0, capacity - activeCount)
  const deadlinePassed = isDeadlinePassed(row)
  const full = availableSeats <= 0
  const closedReason = deadlinePassed ? 'deadline_passed' : (full ? 'full' : null)
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    day: row.day,
    category: row.category || 'General',
    venue: row.venue || '',
    start_time: row.start_time || '',
    end_time: row.end_time || '',
    capacity,
    registration_deadline: row.registration_deadline || '',
    status: row.status,
    cover_image: row.cover_image || '',
    is_demo: Boolean(row.is_demo),
    created_at: row.created_at || '',
    registered_count: activeCount,
    available_seats: availableSeats,
    registration_open: row.status === 'published' && !deadlinePassed && !full,
    registration_closed_reason: closedReason,
    my_registration: myReg || null
  }
}

function log(taskId, actor, action, note) {
  db.prepare('INSERT INTO activity (task_id, member_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(taskId, actor.id, action, note, new Date().toISOString())
}

export function listPublicEvents(actor = null) {
  const rows = db.prepare("SELECT * FROM events WHERE status = 'published' ORDER BY day, title").all()
  const counts = new Map(
    db.prepare("SELECT event_id, COUNT(*) AS count FROM event_registrations WHERE status = 'registered' GROUP BY event_id")
      .all()
      .map(r => [r.event_id, r.count])
  )
  const myRegs = actor?.system_role === 'student'
    ? new Map(
        db.prepare('SELECT event_id, status, registered_at, cancelled_at FROM event_registrations WHERE student_id = ?')
          .all(actor.id)
          .map(r => [r.event_id, { status: r.status, registered_at: r.registered_at, cancelled_at: r.cancelled_at }])
      )
    : new Map()
  return rows.map(row => formatPublicEvent(row, counts.get(row.id) || 0, myRegs.get(row.id) || null))
}

export function getPublicEvent(id, actor = null) {
  const row = db.prepare("SELECT * FROM events WHERE id = ? AND status = 'published'").get(id)
  if (!row) throw new PlannerError(404, 'Event not found.')
  const activeCount = db.prepare("SELECT COUNT(*) AS count FROM event_registrations WHERE event_id = ? AND status = 'registered'").get(id).count
  const myReg = actor?.system_role === 'student'
    ? db.prepare('SELECT status, registered_at, cancelled_at FROM event_registrations WHERE event_id = ? AND student_id = ?').get(id, actor.id) || null
    : null
  return formatPublicEvent(row, activeCount, myReg)
}

export function listStudentRegistrations(actor) {
  requireSystemRole(actor, ['student'], 'Only students have event registrations.')
  const rows = db.prepare(`
    SELECT r.id AS registration_id, r.status AS registration_status, r.registered_at, r.cancelled_at,
           e.*
    FROM event_registrations r
    JOIN events e ON e.id = r.event_id
    WHERE r.student_id = ?
    ORDER BY CASE WHEN r.status = 'registered' THEN 0 ELSE 1 END, e.day ASC, r.registered_at DESC
  `).all(actor.id)
  const counts = new Map(
    db.prepare("SELECT event_id, COUNT(*) AS count FROM event_registrations WHERE status = 'registered' GROUP BY event_id")
      .all()
      .map(r => [r.event_id, r.count])
  )
  return rows.map(row => ({
    registration_id: row.registration_id,
    registration_status: row.registration_status,
    registered_at: row.registered_at,
    cancelled_at: row.cancelled_at,
    event: formatPublicEvent(row, counts.get(row.id) || 0, {
      status: row.registration_status,
      registered_at: row.registered_at,
      cancelled_at: row.cancelled_at
    })
  }))
}

export function registerForEvent(eventId, actor) {
  requireSystemRole(actor, ['student'], 'Only students can register for events.')
  const result = immediateTransaction(() => {
    const event = eventById.get(eventId)
    if (!event) throw new PlannerError(404, 'Event not found.')
    if (event.status !== 'published') throw new PlannerError(400, 'This event is not open for registration.')
    const existing = db.prepare('SELECT * FROM event_registrations WHERE event_id = ? AND student_id = ?').get(eventId, actor.id)
    if (existing && existing.status === 'registered') {
      throw new PlannerError(409, 'You are already registered for this event.')
    }
    if (isDeadlinePassed(event)) {
      throw new PlannerError(400, 'Registration deadline has passed.')
    }
    const activeCount = db.prepare("SELECT COUNT(*) AS count FROM event_registrations WHERE event_id = ? AND status = 'registered'").get(eventId).count
    if (activeCount >= Number(event.capacity || 0)) {
      throw new PlannerError(409, 'This event has reached full capacity.')
    }
    const now = new Date().toISOString()
    if (existing) {
      db.prepare("UPDATE event_registrations SET status = 'registered', registered_at = ?, cancelled_at = '' WHERE id = ?")
        .run(now, existing.id)
      return { id: existing.id, event_id: eventId, student_id: actor.id, status: 'registered', registered_at: now }
    }
    const regId = randomUUID()
    db.prepare("INSERT INTO event_registrations (id, event_id, student_id, registered_at, status, cancelled_at) VALUES (?, ?, ?, ?, 'registered', '')")
      .run(regId, eventId, actor.id, now)
    return { id: regId, event_id: eventId, student_id: actor.id, status: 'registered', registered_at: now }
  })
  return { registration: result, event: getPublicEvent(eventId, actor) }
}

export function cancelRegistration(eventId, actor) {
  requireSystemRole(actor, ['student'], 'Only students can cancel their event registrations.')
  immediateTransaction(() => {
    const event = eventById.get(eventId)
    if (!event) throw new PlannerError(404, 'Event not found.')
    const existing = db.prepare('SELECT * FROM event_registrations WHERE event_id = ? AND student_id = ?').get(eventId, actor.id)
    if (!existing || existing.status !== 'registered') {
      throw new PlannerError(404, 'No active registration found for this event.')
    }
    db.prepare("UPDATE event_registrations SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND student_id = ?")
      .run(new Date().toISOString(), existing.id, actor.id)
  })
  return {
    cancelled: true,
    event: eventById.get(eventId)?.status === 'published' ? getPublicEvent(eventId, actor) : null
  }
}

export function getEventRegistrations(eventId, actor) {
  const event = requireEventOrganizer(eventId, actor)
  const rows = db.prepare(`
    SELECT r.id, r.student_id, r.registered_at, r.status, r.cancelled_at,
           p.name, p.department, p.year_label
    FROM event_registrations r
    JOIN people p ON p.id = r.student_id
    WHERE r.event_id = ?
    ORDER BY CASE WHEN r.status = 'registered' THEN 0 ELSE 1 END, r.registered_at DESC
  `).all(eventId)
  const registeredCount = rows.filter(r => r.status === 'registered').length
  const cancelledCount = rows.filter(r => r.status === 'cancelled').length
  const capacity = Number(event.capacity || 0)
  return {
    event: {
      id: event.id,
      title: event.title,
      day: event.day,
      venue: event.venue || '',
      capacity,
      status: event.status,
      registration_deadline: event.registration_deadline || ''
    },
    summary: {
      registered_count: registeredCount,
      cancelled_count: cancelledCount,
      capacity,
      available_seats: Math.max(0, capacity - registeredCount)
    },
    registrations: rows
  }
}

export function createEvent(actor, payload = {}) {
  requireManager(actor)
  const id = randomUUID()
  const title = requiredText(payload.title, 'Event name', 90)
  const goal = requiredText(payload.goal, 'Event goal', 280)
  const day = dayValue(payload.day)
  const status = eventStatusValue(payload.status, 'draft')
  const category = optionalText(payload.category, 'Category', 50, 'General')
  const venue = optionalText(payload.venue, 'Venue', 140, '')
  const startTime = timeValue(payload.start_time, 'Start time')
  const endTime = timeValue(payload.end_time, 'End time')
  if (startTime && endTime && endTime < startTime) {
    throw new PlannerError(400, 'End time cannot be earlier than start time.')
  }
  const capacity = capacityValue(payload.capacity, 50)
  const deadline = deadlineValue(payload.registration_deadline, day)
  const volunteerTarget = capacityValue(payload.volunteer_target, 0)
  const coverImage = coverImageValue(payload.cover_image, '')
  const createdAt = new Date().toISOString()

  transaction(() => {
    db.prepare(`
      INSERT INTO events (id, title, goal, day, status, category, venue, start_time, end_time, capacity, registration_deadline, created_at, organizer_id, volunteer_target, cover_image)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, goal, day, status, category, venue, startTime, endTime, capacity, deadline, createdAt, actor.id, volunteerTarget, coverImage)
    db.prepare('INSERT OR IGNORE INTO event_organizers (event_id, person_id, role_label, assigned_at) VALUES (?, ?, ?, ?)')
      .run(id, actor.id, 'Lead Organizer', createdAt)
  })
  return getEvent(id, actor)
}

export function updateEvent(id, actor, payload = {}) {
  const existing = requireEventOrganizer(id, actor)

  const title = payload.title !== undefined ? requiredText(payload.title, 'Event name', 90) : existing.title
  const goal = payload.goal !== undefined ? requiredText(payload.goal, 'Event goal', 280) : existing.goal
  const day = payload.day !== undefined ? dayValue(payload.day) : existing.day
  const status = payload.status !== undefined ? eventStatusValue(payload.status, existing.status) : existing.status
  const category = payload.category !== undefined ? optionalText(payload.category, 'Category', 50, 'General') : (existing.category || 'General')
  const venue = payload.venue !== undefined ? optionalText(payload.venue, 'Venue', 140, '') : (existing.venue || '')
  const startTime = payload.start_time !== undefined ? timeValue(payload.start_time, 'Start time') : (existing.start_time || '')
  const endTime = payload.end_time !== undefined ? timeValue(payload.end_time, 'End time') : (existing.end_time || '')
  if (startTime && endTime && endTime < startTime) {
    throw new PlannerError(400, 'End time cannot be earlier than start time.')
  }
  const capacity = payload.capacity !== undefined ? capacityValue(payload.capacity, Number(existing.capacity || 50)) : Number(existing.capacity || 50)
  const deadline = payload.registration_deadline !== undefined
    ? deadlineValue(payload.registration_deadline, day)
    : (existing.registration_deadline && existing.registration_deadline <= day ? existing.registration_deadline : '')
  const volunteerTarget = payload.volunteer_target !== undefined
    ? capacityValue(payload.volunteer_target, Number(existing.volunteer_target || 0))
    : Number(existing.volunteer_target || 0)
  const coverImage = payload.cover_image !== undefined
    ? coverImageValue(payload.cover_image, '')
    : (existing.cover_image || '')

  db.prepare(`
    UPDATE events
    SET title = ?, goal = ?, day = ?, status = ?, category = ?, venue = ?, start_time = ?, end_time = ?, capacity = ?, registration_deadline = ?, volunteer_target = ?, cover_image = ?
    WHERE id = ?
  `).run(title, goal, day, status, category, venue, startTime, endTime, capacity, deadline, volunteerTarget, coverImage, id)
  return getEvent(id, actor)
}

export function createTask(eventId, actor, { title, due, essential } = {}) {
  requireEventOrganizer(eventId, actor)
  if (typeof essential !== 'boolean') throw new PlannerError(400, 'Specify whether the task is essential.')
  const id = randomUUID()
  return transaction(() => {
    db.prepare("INSERT INTO tasks (id, event_id, title, due, status, essential, note) VALUES (?, ?, ?, ?, 'open', ?, '')").run(
      id, eventId, requiredText(title, 'Task name', 120), dayValue(due), Number(essential)
    )
    log(id, actor, 'created', '')
    return getEvent(eventId, actor)
  })
}

export function updateTask(id, actor, { action, note } = {}) {
  requireActiveActor(actor)
  if (!['submitted', 'blocked'].includes(action)) {
    throw new PlannerError(400, 'Choose a valid task action.')
  }
  return transaction(() => {
    const task = taskById.get(id)
    if (!task) throw new PlannerError(404, 'Task not found.')
    if (task.owner_id !== actor.id) throw new PlannerError(403, 'Only the assigned owner can update this task.')
    if (task.status === 'approved') throw new PlannerError(409, 'This task is already approved.')
    if (task.status === 'submitted') throw new PlannerError(409, 'This task is already submitted.')
    const detail = requiredText(note, action === 'blocked' ? 'Blocker' : 'Evidence', 1000)
    db.prepare('UPDATE tasks SET status = ?, note = ? WHERE id = ?').run(action, detail, id)
    log(id, actor, action, detail)
    return getEvent(task.event_id)
  })
}
