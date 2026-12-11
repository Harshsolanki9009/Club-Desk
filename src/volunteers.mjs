import { randomUUID } from 'node:crypto'
import { db, immediateTransaction, PlannerError, transaction } from './store.mjs'
import { isEventOrganizer, requireActiveActor, requireEventOrganizer, requireSystemRole } from './auth.mjs'

export const DEFAULT_VOLUNTEER_ROLES = Object.freeze([
  'Registration Desk',
  'Technical Team',
  'Decoration',
  'Hospitality',
  'Documentation',
  'Stage Management',
  'Media and Photography'
])

export const APP_STATUSES = Object.freeze(['pending', 'approved', 'rejected', 'withdrawn'])
export const VOL_TASK_STATUSES = Object.freeze(['open', 'in_progress', 'completed', 'blocked'])
export const ISSUE_CATEGORIES = Object.freeze([
  'absence', 'role_change', 'task_delay', 'withdrawal', 'coordination', 'shortage', 'other'
])
export const ISSUE_PRIORITIES = Object.freeze(['low', 'medium', 'high', 'urgent'])
export const ISSUE_STATUSES = Object.freeze(['open', 'under_review', 'resolved'])

function reqText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new PlannerError(400, `${label} must be 1–${max} characters.`)
  }
  return value.trim()
}

function optText(value, label, max) {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') throw new PlannerError(400, `${label} must be text.`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new PlannerError(400, `${label} must be at most ${max} characters.`)
  return trimmed
}

function parseVolunteerRoles(raw) {
  try {
    const parsed = JSON.parse(raw || '[]')
    if (Array.isArray(parsed) && parsed.length) return parsed
  } catch {}
  return [...DEFAULT_VOLUNTEER_ROLES]
}

function dueValue(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PlannerError(400, 'Enter a valid due date or date/time.')
  }
  const trimmed = value.trim()
  const datePart = trimmed.slice(0, 10)
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(datePart) && new Date(datePart)
  if (!parsedDate || Number.isNaN(parsedDate.valueOf()) || parsedDate.toISOString().slice(0, 10) !== datePart) {
    throw new PlannerError(400, 'Enter a valid due date (YYYY-MM-DD or YYYY-MM-DDTHH:MM).')
  }
  if (trimmed.length === 10) return trimmed
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(trimmed)) {
    const timePart = trimmed.slice(11)
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(timePart)) return trimmed
  }
  throw new PlannerError(400, 'Enter a valid due date (YYYY-MM-DD or YYYY-MM-DDTHH:MM).')
}

function isTaskOverdue(task, now = new Date()) {
  if (task.status === 'completed') return false
  const due = String(task.due || '')
  if (!due) return false
  if (due.length === 10) {
    const today = now.toLocaleDateString('en-CA')
    return due < today
  }
  const parsed = Date.parse(due.replace(' ', 'T'))
  return !Number.isNaN(parsed) && parsed < now.getTime()
}

function isActivelyRegistered(eventId, studentId) {
  return Boolean(
    db.prepare("SELECT 1 FROM event_registrations WHERE event_id = ? AND student_id = ? AND status = 'registered'")
      .get(eventId, studentId)
  )
}

function activeVolunteerRow(eventId, studentId) {
  return db.prepare("SELECT * FROM event_volunteers WHERE event_id = ? AND student_id = ? AND status = 'active'")
    .get(eventId, studentId) || null
}

// ---------------------------------------------------------------------------
// Student Volunteer Applications & Overview
// ---------------------------------------------------------------------------

export function applyToVolunteer(eventId, actor, payload = {}) {
  requireSystemRole(actor, ['student'], 'Only students can apply for volunteering.')
  const preferredRole = reqText(payload.preferred_role, 'Preferred volunteer role', 80)
  const skills = reqText(payload.skills, 'Skills or experience', 280)
  const availability = reqText(payload.availability, 'Availability', 160)
  const motivation = reqText(payload.motivation, 'Motivation', 500)

  return immediateTransaction(() => {
    const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId)
    if (!event) throw new PlannerError(404, 'Event not found.')
    if (event.status !== 'published') throw new PlannerError(400, 'Volunteer applications are only open for published events.')
    if (!isActivelyRegistered(eventId, actor.id)) {
      throw new PlannerError(400, 'You must register for this event before applying as a volunteer.')
    }
    if (activeVolunteerRow(eventId, actor.id)) {
      throw new PlannerError(409, 'You are already an approved volunteer for this event.')
    }
    const existingActive = db.prepare(
      "SELECT 1 FROM volunteer_applications WHERE event_id = ? AND student_id = ? AND status IN ('pending', 'approved')"
    ).get(eventId, actor.id)
    if (existingActive) {
      throw new PlannerError(409, 'You already have an active volunteer application for this event.')
    }

    const id = randomUUID()
    const now = new Date().toISOString()
    db.prepare(`
      INSERT INTO volunteer_applications
        (id, event_id, student_id, preferred_role, skills, availability, motivation, status, decision_note, reviewed_by, reviewed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', '', NULL, '', ?, ?)
    `).run(id, eventId, actor.id, preferredRole, skills, availability, motivation, now, now)
    return db.prepare('SELECT * FROM volunteer_applications WHERE id = ?').get(id)
  })
}

export function withdrawApplication(appId, actor) {
  requireSystemRole(actor, ['student'], 'Only students can withdraw volunteer applications.')
  return transaction(() => {
    const app = db.prepare('SELECT * FROM volunteer_applications WHERE id = ?').get(appId)
    if (!app) throw new PlannerError(404, 'Volunteer application not found.')
    if (app.student_id !== actor.id) {
      throw new PlannerError(403, 'You can only withdraw your own volunteer application.')
    }
    if (app.status !== 'pending') {
      throw new PlannerError(409, 'Only pending applications can be withdrawn.')
    }
    const now = new Date().toISOString()
    db.prepare("UPDATE volunteer_applications SET status = 'withdrawn', updated_at = ? WHERE id = ?").run(now, appId)
    return db.prepare('SELECT * FROM volunteer_applications WHERE id = ?').get(appId)
  })
}

export function getStudentVolunteerOverview(actor) {
  requireSystemRole(actor, ['student'], 'Only students have a volunteer dashboard.')
  const registeredEvents = db.prepare(`
    SELECT e.id, e.title, e.day, e.venue, e.category, e.status, e.volunteer_roles, r.registered_at
    FROM event_registrations r
    JOIN events e ON e.id = r.event_id
    WHERE r.student_id = ? AND r.status = 'registered'
    ORDER BY e.day ASC
  `).all(actor.id).map(row => ({
    ...row,
    volunteer_roles: parseVolunteerRoles(row.volunteer_roles)
  }))

  const applications = db.prepare(`
    SELECT a.*, e.title AS event_title, e.day AS event_day, e.venue AS event_venue,
           v.assigned_role, v.shift_time, v.assignment_note
    FROM volunteer_applications a
    JOIN events e ON e.id = a.event_id
    LEFT JOIN event_volunteers v ON v.event_id = a.event_id AND v.student_id = a.student_id AND v.status = 'active'
    WHERE a.student_id = ?
    ORDER BY a.created_at DESC
  `).all(actor.id)

  const assignments = db.prepare(`
    SELECT v.id, v.event_id, v.assigned_role, v.shift_time, v.assignment_note, v.source, v.created_at,
           e.title AS event_title, e.day AS event_day, e.venue AS event_venue
    FROM event_volunteers v
    JOIN events e ON e.id = v.event_id
    WHERE v.student_id = ? AND v.status = 'active'
    ORDER BY e.day ASC
  `).all(actor.id)

  const tasks = db.prepare(`
    SELECT t.*, e.title AS event_title, e.day AS event_day
    FROM volunteer_tasks t
    JOIN events e ON e.id = t.event_id
    WHERE t.student_id = ?
    ORDER BY t.due ASC, t.created_at DESC
  `).all(actor.id)

  const issues = db.prepare(`
    SELECT i.*, e.title AS event_title, p.name AS assigned_organizer_name
    FROM volunteer_issues i
    JOIN events e ON e.id = i.event_id
    LEFT JOIN people p ON p.id = i.assigned_organizer_id
    WHERE i.reporter_id = ?
    ORDER BY i.created_at DESC
  `).all(actor.id)

  return { registered_events: registeredEvents, applications, assignments, tasks, issues }
}

// ---------------------------------------------------------------------------
// Organizer Application & Volunteer Roster Management
// ---------------------------------------------------------------------------

export function listEventApplications(eventId, actor, statusFilter = '') {
  requireEventOrganizer(eventId, actor)
  const filter = (statusFilter || '').trim()
  if (filter && !APP_STATUSES.includes(filter)) {
    throw new PlannerError(400, 'Invalid application status filter.')
  }
  const baseSql = `
    SELECT a.*, p.name, p.department, p.year_label, p.skills AS profile_skills,
           r.name AS reviewer_name
    FROM volunteer_applications a
    JOIN people p ON p.id = a.student_id
    LEFT JOIN people r ON r.id = a.reviewed_by
    WHERE a.event_id = ?
  `
  const rows = filter
    ? db.prepare(baseSql + ' AND a.status = ? ORDER BY a.created_at DESC').all(eventId, filter)
    : db.prepare(baseSql + " ORDER BY CASE WHEN a.status = 'pending' THEN 0 ELSE 1 END, a.created_at DESC").all(eventId)
  return rows
}

export function decideApplication(appId, actor, payload = {}) {
  const decision = payload.decision
  if (!['approved', 'rejected'].includes(decision)) {
    throw new PlannerError(400, "Decision must be 'approved' or 'rejected'.")
  }
  const decisionNote = optText(payload.decision_note, 'Decision note', 500)
  const assignedRole = decision === 'approved' ? optText(payload.assigned_role, 'Assigned role', 80) : ''

  return immediateTransaction(() => {
    const app = db.prepare('SELECT * FROM volunteer_applications WHERE id = ?').get(appId)
    if (!app) throw new PlannerError(404, 'Volunteer application not found.')
    requireEventOrganizer(app.event_id, actor)
    if (app.status !== 'pending') {
      throw new PlannerError(409, 'This application has already been processed.')
    }
    const now = new Date().toISOString()
    if (decision === 'approved') {
      if (!isActivelyRegistered(app.event_id, app.student_id)) {
        throw new PlannerError(400, 'Student must be actively registered for this event to be approved.')
      }
      if (activeVolunteerRow(app.event_id, app.student_id)) {
        throw new PlannerError(409, 'This student is already an active volunteer for this event.')
      }
      db.prepare(`
        UPDATE volunteer_applications
        SET status = 'approved', decision_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(decisionNote, actor.id, now, now, appId)

      const volId = randomUUID()
      db.prepare(`
        INSERT INTO event_volunteers
          (id, event_id, student_id, assigned_role, shift_time, assignment_note, source, application_id, status, added_by, removal_reason, removed_by, removed_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, '', '', 'application', ?, 'active', ?, '', NULL, '', ?, ?)
      `).run(volId, app.event_id, app.student_id, assignedRole, appId, actor.id, now, now)
    } else {
      db.prepare(`
        UPDATE volunteer_applications
        SET status = 'rejected', decision_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(decisionNote, actor.id, now, now, appId)
    }
    return db.prepare('SELECT * FROM volunteer_applications WHERE id = ?').get(appId)
  })
}

export function searchVolunteerCandidates(eventId, actor, query = '') {
  requireEventOrganizer(eventId, actor)
  const q = `%${String(query || '').trim().toLowerCase()}%`
  return db.prepare(`
    SELECT p.id, p.name, p.department, p.year_label, p.skills, r.registered_at
    FROM event_registrations r
    JOIN people p ON p.id = r.student_id
    WHERE r.event_id = ?
      AND r.status = 'registered'
      AND p.system_role = 'student'
      AND p.active = 1
      AND p.id NOT IN (
        SELECT student_id FROM event_volunteers WHERE event_id = ? AND status = 'active'
      )
      AND (
        lower(p.name) LIKE ?
        OR lower(p.department) LIKE ?
        OR lower(p.skills) LIKE ?
      )
    ORDER BY p.name ASC
  `).all(eventId, eventId, q, q, q)
}

export function listEventVolunteers(eventId, actor) {
  requireEventOrganizer(eventId, actor)
  return db.prepare(`
    SELECT v.*, p.name, p.department, p.year_label, p.skills
    FROM event_volunteers v
    JOIN people p ON p.id = v.student_id
    WHERE v.event_id = ?
    ORDER BY CASE WHEN v.status = 'active' THEN 0 ELSE 1 END, p.name ASC
  `).all(eventId)
}

export function addVolunteerManually(eventId, actor, payload = {}) {
  requireEventOrganizer(eventId, actor)
  if (payload.confirmed !== true) {
    throw new PlannerError(400, 'Please confirm before manually adding a volunteer.')
  }
  const studentId = reqText(payload.student_id, 'Student ID', 80)
  const assignedRole = optText(payload.assigned_role, 'Assigned role', 80)
  const shiftTime = optText(payload.shift_time, 'Shift time', 80)
  const assignmentNote = optText(payload.assignment_note, 'Assignment note', 300)

  return immediateTransaction(() => {
    const student = db.prepare('SELECT * FROM people WHERE id = ?').get(studentId)
    if (!student || student.system_role !== 'student' || !student.active) {
      throw new PlannerError(404, 'Selected active student account was not found.')
    }
    if (!isActivelyRegistered(eventId, studentId)) {
      throw new PlannerError(400, 'Student must be registered for this event before being added as a volunteer.')
    }
    if (activeVolunteerRow(eventId, studentId)) {
      throw new PlannerError(409, 'This student is already an active volunteer for this event.')
    }

    const volId = randomUUID()
    const now = new Date().toISOString()
    db.prepare(`
      INSERT INTO event_volunteers
        (id, event_id, student_id, assigned_role, shift_time, assignment_note, source, application_id, status, added_by, removal_reason, removed_by, removed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'manual', NULL, 'active', ?, '', NULL, '', ?, ?)
    `).run(volId, eventId, studentId, assignedRole, shiftTime, assignmentNote, actor.id, now, now)

    return db.prepare(`
      SELECT v.*, p.name, p.department, p.year_label, p.skills
      FROM event_volunteers v
      JOIN people p ON p.id = v.student_id
      WHERE v.id = ?
    `).get(volId)
  })
}

export function updateVolunteerAssignment(volId, actor, payload = {}) {
  return transaction(() => {
    const vol = db.prepare('SELECT * FROM event_volunteers WHERE id = ?').get(volId)
    if (!vol) throw new PlannerError(404, 'Volunteer record not found.')
    requireEventOrganizer(vol.event_id, actor)
    if (vol.status !== 'active') {
      throw new PlannerError(400, 'Roles can only be assigned to approved active volunteers.')
    }
    const assignedRole = payload.assigned_role !== undefined
      ? optText(payload.assigned_role, 'Assigned role', 80)
      : vol.assigned_role
    const shiftTime = payload.shift_time !== undefined
      ? optText(payload.shift_time, 'Shift time', 80)
      : vol.shift_time
    const assignmentNote = payload.assignment_note !== undefined
      ? optText(payload.assignment_note, 'Assignment note', 300)
      : vol.assignment_note
    const now = new Date().toISOString()

    db.prepare(`
      UPDATE event_volunteers
      SET assigned_role = ?, shift_time = ?, assignment_note = ?, updated_at = ?
      WHERE id = ?
    `).run(assignedRole, shiftTime, assignmentNote, now, volId)

    return db.prepare(`
      SELECT v.*, p.name, p.department, p.year_label, p.skills
      FROM event_volunteers v
      JOIN people p ON p.id = v.student_id
      WHERE v.id = ?
    `).get(volId)
  })
}

export function removeVolunteer(volId, actor, payload = {}) {
  const reason = reqText(payload.reason, 'Removal reason', 300)
  return transaction(() => {
    const vol = db.prepare('SELECT * FROM event_volunteers WHERE id = ?').get(volId)
    if (!vol) throw new PlannerError(404, 'Volunteer record not found.')
    requireEventOrganizer(vol.event_id, actor)
    if (vol.status !== 'active') {
      throw new PlannerError(409, 'This volunteer has already been removed.')
    }
    const now = new Date().toISOString()
    db.prepare(`
      UPDATE event_volunteers
      SET status = 'removed', removal_reason = ?, removed_by = ?, removed_at = ?, updated_at = ?
      WHERE id = ?
    `).run(reason, actor.id, now, now, volId)

    return db.prepare('SELECT * FROM event_volunteers WHERE id = ?').get(volId)
  })
}

export function updateVolunteerSettings(eventId, actor, payload = {}) {
  const event = requireEventOrganizer(eventId, actor)
  let target = Number(event.volunteer_target || 0)
  if (payload.volunteer_target !== undefined && payload.volunteer_target !== '') {
    const n = typeof payload.volunteer_target === 'number' ? payload.volunteer_target : Number(payload.volunteer_target)
    if (!Number.isInteger(n) || n < 0 || n > 10000) {
      throw new PlannerError(400, 'Volunteer target must be a whole number from 0 to 10000.')
    }
    target = n
  }
  let roles = parseVolunteerRoles(event.volunteer_roles)
  if (payload.volunteer_roles !== undefined) {
    const rawList = Array.isArray(payload.volunteer_roles)
      ? payload.volunteer_roles
      : String(payload.volunteer_roles).split(',').map(s => s.trim())
    const clean = [...new Set(rawList.filter(Boolean).map(r => reqText(r, 'Volunteer role', 60)))]
    if (!clean.length || clean.length > 20) {
      throw new PlannerError(400, 'Provide between 1 and 20 volunteer roles.')
    }
    roles = clean
  }
  db.prepare('UPDATE events SET volunteer_target = ?, volunteer_roles = ? WHERE id = ?')
    .run(target, JSON.stringify(roles), eventId)
  return { volunteer_target: target, volunteer_roles: roles }
}

// ---------------------------------------------------------------------------
// Volunteer Tasks
// ---------------------------------------------------------------------------

export function listVolunteerTasks(eventId, actor) {
  requireEventOrganizer(eventId, actor)
  return db.prepare(`
    SELECT t.*, p.name AS volunteer_name, v.assigned_role
    FROM volunteer_tasks t
    JOIN people p ON p.id = t.student_id
    LEFT JOIN event_volunteers v ON v.event_id = t.event_id AND v.student_id = t.student_id AND v.status = 'active'
    WHERE t.event_id = ?
    ORDER BY t.due ASC, t.created_at DESC
  `).all(eventId)
}

export function createVolunteerTask(eventId, actor, payload = {}) {
  requireEventOrganizer(eventId, actor)
  const studentId = reqText(payload.student_id, 'Assigned volunteer', 80)
  const title = reqText(payload.title, 'Task title', 120)
  const description = optText(payload.description, 'Description', 500)
  const due = dueValue(payload.due)
  const notes = optText(payload.notes, 'Notes', 500)

  if (!activeVolunteerRow(eventId, studentId)) {
    throw new PlannerError(400, 'Volunteer tasks can only be assigned to approved active volunteers for this event.')
  }

  const id = randomUUID()
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO volunteer_tasks (id, event_id, student_id, title, description, due, status, notes, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)
  `).run(id, eventId, studentId, title, description, due, notes, actor.id, now, now)

  return db.prepare(`
    SELECT t.*, p.name AS volunteer_name
    FROM volunteer_tasks t
    JOIN people p ON p.id = t.student_id
    WHERE t.id = ?
  `).get(id)
}

export function updateVolunteerTask(taskId, actor, payload = {}) {
  requireActiveActor(actor)
  return transaction(() => {
    const task = db.prepare('SELECT * FROM volunteer_tasks WHERE id = ?').get(taskId)
    if (!task) throw new PlannerError(404, 'Volunteer task not found.')

    const organizer = isEventOrganizer(task.event_id, actor)
    if (!organizer) {
      if (actor.system_role !== 'student' || task.student_id !== actor.id) {
        throw new PlannerError(403, 'You do not have permission to update this volunteer task.')
      }
      if (payload.student_id !== undefined || payload.title !== undefined || payload.description !== undefined || payload.due !== undefined) {
        throw new PlannerError(403, 'Only an organizer can reassign or edit volunteer task definitions.')
      }
    }

    const nextStatus = payload.status !== undefined ? payload.status : task.status
    if (!VOL_TASK_STATUSES.includes(nextStatus)) {
      throw new PlannerError(400, 'Choose a valid volunteer task status.')
    }
    const nextNotes = payload.notes !== undefined ? optText(payload.notes, 'Notes', 1000) : task.notes
    if (nextStatus === 'blocked' && !nextNotes) {
      throw new PlannerError(400, 'Describe the blocker in notes when marking a task blocked.')
    }

    let nextStudentId = task.student_id
    let nextTitle = task.title
    let nextDescription = task.description
    let nextDue = task.due
    if (organizer) {
      if (payload.student_id !== undefined) {
        nextStudentId = reqText(payload.student_id, 'Assigned volunteer', 80)
        if (!activeVolunteerRow(task.event_id, nextStudentId)) {
          throw new PlannerError(400, 'Volunteer tasks can only be assigned to approved active volunteers for this event.')
        }
      }
      if (payload.title !== undefined) nextTitle = reqText(payload.title, 'Task title', 120)
      if (payload.description !== undefined) nextDescription = optText(payload.description, 'Description', 500)
      if (payload.due !== undefined) nextDue = dueValue(payload.due)
    }

    const now = new Date().toISOString()
    db.prepare(`
      UPDATE volunteer_tasks
      SET student_id = ?, title = ?, description = ?, due = ?, status = ?, notes = ?, updated_at = ?
      WHERE id = ?
    `).run(nextStudentId, nextTitle, nextDescription, nextDue, nextStatus, nextNotes, now, taskId)

    return db.prepare(`
      SELECT t.*, p.name AS volunteer_name
      FROM volunteer_tasks t
      JOIN people p ON p.id = t.student_id
      WHERE t.id = ?
    `).get(taskId)
  })
}

// ---------------------------------------------------------------------------
// Volunteer Issue Management
// ---------------------------------------------------------------------------

export function createIssue(eventId, actor, payload = {}) {
  requireActiveActor(actor)
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId)
  if (!event) throw new PlannerError(404, 'Event not found.')

  if (actor.system_role === 'student') {
    if (!isActivelyRegistered(eventId, actor.id) && !activeVolunteerRow(eventId, actor.id)) {
      throw new PlannerError(403, 'Only registered attendees or volunteers for this event can report issues.')
    }
  } else {
    requireEventOrganizer(eventId, actor)
  }

  const category = payload.category
  if (!ISSUE_CATEGORIES.includes(category)) {
    throw new PlannerError(400, 'Choose a valid issue category.')
  }
  const description = reqText(payload.description, 'Issue description', 1000)
  const priority = payload.priority || 'medium'
  if (!ISSUE_PRIORITIES.includes(priority)) {
    throw new PlannerError(400, 'Choose a valid issue priority.')
  }

  const id = randomUUID()
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO volunteer_issues
      (id, event_id, reporter_id, category, description, priority, status, resolution_note, assigned_organizer_id, resolved_by, created_at, updated_at, resolved_at)
    VALUES (?, ?, ?, ?, ?, ?, 'open', '', NULL, NULL, ?, ?, '')
  `).run(id, eventId, actor.id, category, description, priority, now, now)

  return db.prepare(`
    SELECT i.*, p.name AS reporter_name
    FROM volunteer_issues i
    JOIN people p ON p.id = i.reporter_id
    WHERE i.id = ?
  `).get(id)
}

export function listEventIssues(eventId, actor) {
  requireActiveActor(actor)
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId)
  if (!event) throw new PlannerError(404, 'Event not found.')

  if (actor.system_role === 'student') {
    return db.prepare(`
      SELECT i.*, p.name AS reporter_name, o.name AS assigned_organizer_name
      FROM volunteer_issues i
      JOIN people p ON p.id = i.reporter_id
      LEFT JOIN people o ON o.id = i.assigned_organizer_id
      WHERE i.event_id = ? AND i.reporter_id = ?
      ORDER BY i.created_at DESC
    `).all(eventId, actor.id)
  }

  requireEventOrganizer(eventId, actor)
  return db.prepare(`
    SELECT i.*, p.name AS reporter_name, p.department AS reporter_department, p.year_label AS reporter_year,
           o.name AS assigned_organizer_name
    FROM volunteer_issues i
    JOIN people p ON p.id = i.reporter_id
    LEFT JOIN people o ON o.id = i.assigned_organizer_id
    WHERE i.event_id = ?
    ORDER BY CASE i.status WHEN 'open' THEN 0 WHEN 'under_review' THEN 1 ELSE 2 END, i.created_at DESC
  `).all(eventId)
}

export function listStudentIssues(actor) {
  requireSystemRole(actor, ['student'], 'Only students have personal issue reports.')
  return db.prepare(`
    SELECT i.*, e.title AS event_title, o.name AS assigned_organizer_name
    FROM volunteer_issues i
    JOIN events e ON e.id = i.event_id
    LEFT JOIN people o ON o.id = i.assigned_organizer_id
    WHERE i.reporter_id = ?
    ORDER BY i.created_at DESC
  `).all(actor.id)
}

export function getIssue(issueId, actor) {
  requireActiveActor(actor)
  const issue = db.prepare(`
    SELECT i.*, p.name AS reporter_name, o.name AS assigned_organizer_name
    FROM volunteer_issues i
    JOIN people p ON p.id = i.reporter_id
    LEFT JOIN people o ON o.id = i.assigned_organizer_id
    WHERE i.id = ?
  `).get(issueId)
  if (!issue) throw new PlannerError(404, 'Issue not found.')

  if (actor.system_role === 'student') {
    if (issue.reporter_id !== actor.id) {
      throw new PlannerError(403, 'You can only view your own reported issues.')
    }
    return issue
  }
  requireEventOrganizer(issue.event_id, actor)
  return issue
}

export function updateIssue(issueId, actor, payload = {}) {
  return transaction(() => {
    const issue = db.prepare('SELECT * FROM volunteer_issues WHERE id = ?').get(issueId)
    if (!issue) throw new PlannerError(404, 'Issue not found.')
    requireEventOrganizer(issue.event_id, actor)

    const priority = payload.priority !== undefined ? payload.priority : issue.priority
    if (!ISSUE_PRIORITIES.includes(priority)) {
      throw new PlannerError(400, 'Choose a valid issue priority.')
    }
    const status = payload.status !== undefined ? payload.status : issue.status
    if (!ISSUE_STATUSES.includes(status)) {
      throw new PlannerError(400, 'Choose a valid issue status.')
    }
    const resolutionNote = payload.resolution_note !== undefined
      ? optText(payload.resolution_note, 'Resolution note', 1000)
      : issue.resolution_note

    let assignedOrganizerId = issue.assigned_organizer_id
    if (payload.assigned_organizer_id !== undefined) {
      if (!payload.assigned_organizer_id) {
        assignedOrganizerId = null
      } else {
        const org = db.prepare("SELECT id FROM people WHERE id = ? AND system_role IN ('organizer','admin') AND active = 1")
          .get(payload.assigned_organizer_id)
        if (!org) throw new PlannerError(400, 'Assigned organizer must be an active organizer or admin.')
        assignedOrganizerId = org.id
      }
    } else if (!assignedOrganizerId && status !== 'open') {
      assignedOrganizerId = actor.id
    }

    const now = new Date().toISOString()
    const resolvedBy = status === 'resolved' ? (issue.resolved_by || actor.id) : null
    const resolvedAt = status === 'resolved' ? (issue.resolved_at || now) : ''

    db.prepare(`
      UPDATE volunteer_issues
      SET priority = ?, status = ?, resolution_note = ?, assigned_organizer_id = ?, resolved_by = ?, resolved_at = ?, updated_at = ?
      WHERE id = ?
    `).run(priority, status, resolutionNote, assignedOrganizerId, resolvedBy, resolvedAt, now, issueId)

    return getIssue(issueId, actor)
  })
}

// ---------------------------------------------------------------------------
// Organizer Operations Dashboard Metrics
// ---------------------------------------------------------------------------

export function getEventOperations(eventId, actor) {
  const event = requireEventOrganizer(eventId, actor)
  const apps = db.prepare('SELECT status FROM volunteer_applications WHERE event_id = ?').all(eventId)
  const appCounts = { pending: 0, approved: 0, rejected: 0, withdrawn: 0 }
  for (const row of apps) appCounts[row.status] = (appCounts[row.status] || 0) + 1

  const activeVols = db.prepare("SELECT assigned_role FROM event_volunteers WHERE event_id = ? AND status = 'active'").all(eventId)
  const byRole = {}
  for (const v of activeVols) {
    const key = v.assigned_role || 'Unassigned'
    byRole[key] = (byRole[key] || 0) + 1
  }

  const target = Number(event.volunteer_target || 0)
  const approvedVolCount = activeVols.length

  const issues = db.prepare('SELECT status FROM volunteer_issues WHERE event_id = ?').all(eventId)
  let issuesOpen = 0
  let issuesUnderReview = 0
  let issuesResolved = 0
  for (const i of issues) {
    if (i.status === 'open') issuesOpen++
    else if (i.status === 'under_review') issuesUnderReview++
    else if (i.status === 'resolved') issuesResolved++
  }

  const tasks = db.prepare('SELECT status, due FROM volunteer_tasks WHERE event_id = ?').all(eventId)
  let tasksBlocked = 0
  let tasksOverdue = 0
  let tasksCompleted = 0
  for (const t of tasks) {
    if (t.status === 'blocked') tasksBlocked++
    if (t.status === 'completed') tasksCompleted++
    if (isTaskOverdue(t)) tasksOverdue++
  }

  const organizers = db.prepare(`
    SELECT p.id, p.name, p.role
    FROM event_organizers eo
    JOIN people p ON p.id = eo.person_id
    WHERE eo.event_id = ?
    ORDER BY p.name ASC
  `).all(eventId)

  return {
    event: {
      id: event.id,
      title: event.title,
      volunteer_target: target,
      volunteer_roles: parseVolunteerRoles(event.volunteer_roles)
    },
    metrics: {
      applications_pending: appCounts.pending,
      applications_approved: appCounts.approved,
      applications_rejected: appCounts.rejected,
      applications_withdrawn: appCounts.withdrawn,
      approved_volunteers: approvedVolCount,
      volunteer_target: target,
      remaining_volunteers: Math.max(0, target - approvedVolCount),
      volunteers_by_role: byRole,
      issues_open: issuesOpen + issuesUnderReview,
      issues_pending_only: issuesOpen,
      issues_under_review: issuesUnderReview,
      issues_resolved: issuesResolved,
      tasks_total: tasks.length,
      tasks_completed: tasksCompleted,
      tasks_blocked: tasksBlocked,
      tasks_overdue: tasksOverdue
    },
    organizers
  }
}
