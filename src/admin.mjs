import { db, immediateTransaction, PlannerError, transaction } from './store.mjs'
import { requireAdmin, SYSTEM_ROLES } from './auth.mjs'
import { getEvent } from './planner.mjs'

function optText(value, label, max, fallback = '') {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value !== 'string') throw new PlannerError(400, `${label} must be text.`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new PlannerError(400, `${label} must be at most ${max} characters.`)
  return trimmed || fallback
}

export function getAdminOverview(actor) {
  requireAdmin(actor)

  const userCounts = db.prepare(`
    SELECT
      SUM(CASE WHEN system_role = 'student' THEN 1 ELSE 0 END) AS total_students,
      SUM(CASE WHEN system_role = 'organizer' THEN 1 ELSE 0 END) AS total_organizers,
      SUM(CASE WHEN system_role = 'admin' THEN 1 ELSE 0 END) AS total_admins,
      SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) AS total_active_accounts,
      SUM(CASE WHEN active = 0 THEN 1 ELSE 0 END) AS total_inactive_accounts
    FROM people
  `).get()

  const eventCounts = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS events_published,
      SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS events_draft,
      SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END) AS events_archived
    FROM events
  `).get()

  const totalRegistrations = db.prepare(
    "SELECT COUNT(*) AS count FROM event_registrations WHERE status = 'registered'"
  ).get().count

  const totalApprovedVolunteers = db.prepare(
    "SELECT COUNT(*) AS count FROM event_volunteers WHERE status = 'active'"
  ).get().count

  const recentActivity = db.prepare(`
    SELECT a.id, a.action, a.note, a.created_at,
           p.name AS actor_name,
           t.title AS task_title,
           e.id AS event_id,
           e.title AS event_title
    FROM activity a
    JOIN people p ON p.id = a.member_id
    JOIN tasks t ON t.id = a.task_id
    JOIN events e ON e.id = t.event_id
    ORDER BY a.id DESC
    LIMIT 15
  `).all()

  return {
    metrics: {
      total_students: Number(userCounts.total_students || 0),
      total_organizers: Number(userCounts.total_organizers || 0),
      total_admins: Number(userCounts.total_admins || 0),
      total_active_accounts: Number(userCounts.total_active_accounts || 0),
      total_inactive_accounts: Number(userCounts.total_inactive_accounts || 0),
      events_published: Number(eventCounts.events_published || 0),
      events_draft: Number(eventCounts.events_draft || 0),
      events_archived: Number(eventCounts.events_archived || 0),
      total_registrations: Number(totalRegistrations || 0),
      total_approved_volunteers: Number(totalApprovedVolunteers || 0)
    },
    recent_activity: recentActivity
  }
}

export function listAdminUsers(actor, { q = '', role = '', active = '' } = {}) {
  requireAdmin(actor)

  const conditions = []
  const params = []

  const trimmedQuery = String(q || '').trim().toLowerCase()
  if (trimmedQuery) {
    conditions.push('(lower(p.name) LIKE ? OR lower(COALESCE(a.email, \'\')) LIKE ?)')
    const pattern = `%${trimmedQuery}%`
    params.push(pattern, pattern)
  }

  const roleFilter = String(role || '').trim()
  if (roleFilter) {
    if (!SYSTEM_ROLES.includes(roleFilter)) {
      throw new PlannerError(400, 'Invalid system role filter.')
    }
    conditions.push('p.system_role = ?')
    params.push(roleFilter)
  }

  const activeFilter = String(active || '').trim().toLowerCase()
  if (activeFilter !== '') {
    if (['1', 'true', 'active'].includes(activeFilter)) {
      conditions.push('p.active = 1')
    } else if (['0', 'false', 'inactive'].includes(activeFilter)) {
      conditions.push('p.active = 0')
    } else {
      throw new PlannerError(400, 'Invalid active status filter.')
    }
  }

  const whereClause = conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
  return db.prepare(`
    SELECT p.id, p.name, COALESCE(a.email, '') AS email, p.role, p.system_role,
           p.department, p.year_label, p.skills, p.active,
           COALESCE(a.created_at, '') AS created_at,
           (
             SELECT COUNT(*) FROM (
               SELECT event_id FROM event_organizers eo WHERE eo.person_id = p.id
               UNION
               SELECT id AS event_id FROM events e WHERE e.organizer_id = p.id
             )
           ) AS organized_event_count
    FROM people p
    LEFT JOIN accounts a ON a.person_id = p.id
    ${whereClause}
    ORDER BY CASE p.system_role WHEN 'admin' THEN 0 WHEN 'organizer' THEN 1 ELSE 2 END, p.name ASC
  `).all(...params).map(row => ({
    ...row,
    active: Boolean(row.active),
    organized_event_count: Number(row.organized_event_count || 0)
  }))
}

function getSafeAdminUser(id) {
  const row = db.prepare(`
    SELECT p.id, p.name, COALESCE(a.email, '') AS email, p.role, p.system_role,
           p.department, p.year_label, p.skills, p.active,
           COALESCE(a.created_at, '') AS created_at
    FROM people p
    LEFT JOIN accounts a ON a.person_id = p.id
    WHERE p.id = ?
  `).get(id)
  if (!row) return null
  return { ...row, active: Boolean(row.active) }
}

export function setUserActiveStatus(userId, actor, payload = {}) {
  requireAdmin(actor)
  if (typeof payload.active !== 'boolean') {
    throw new PlannerError(400, 'Specify active as a boolean (true or false).')
  }

  return immediateTransaction(() => {
    const target = db.prepare('SELECT id, system_role, active FROM people WHERE id = ?').get(userId)
    if (!target) throw new PlannerError(404, 'User account not found.')

    if (!payload.active && target.system_role === 'admin' && target.active === 1) {
      const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM people WHERE system_role = 'admin' AND active = 1").get().count
      if (activeAdmins <= 1) {
        throw new PlannerError(409, 'Cannot deactivate the last active admin account.')
      }
    }

    const nextActive = payload.active ? 1 : 0
    db.prepare('UPDATE people SET active = ? WHERE id = ?').run(nextActive, userId)
    if (!payload.active) {
      db.prepare('DELETE FROM sessions WHERE person_id = ?').run(userId)
    }
    return getSafeAdminUser(userId)
  })
}

export function setUserSystemRole(userId, actor, payload = {}) {
  requireAdmin(actor)
  const nextRole = payload.system_role
  if (!SYSTEM_ROLES.includes(nextRole)) {
    throw new PlannerError(400, 'Choose a valid system role (student, organizer, or admin).')
  }

  return immediateTransaction(() => {
    const target = db.prepare('SELECT id, role, system_role, active FROM people WHERE id = ?').get(userId)
    if (!target) throw new PlannerError(404, 'User account not found.')

    if (target.system_role === 'admin' && nextRole !== 'admin' && target.active === 1) {
      const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM people WHERE system_role = 'admin' AND active = 1").get().count
      if (activeAdmins <= 1) {
        throw new PlannerError(409, 'Cannot change the role of the last active admin account.')
      }
    }

    let nextDisplayRole = target.role
    if (nextRole === 'organizer' && target.role === 'Student') nextDisplayRole = 'Organizer'
    else if (nextRole === 'student' && ['Organizer', 'Admin'].includes(target.role)) nextDisplayRole = 'Student'
    else if (nextRole === 'admin' && ['Student', 'Organizer'].includes(target.role)) nextDisplayRole = 'Admin'

    db.prepare('UPDATE people SET system_role = ?, role = ? WHERE id = ?').run(nextRole, nextDisplayRole, userId)
    return getSafeAdminUser(userId)
  })
}

function eventOrganizersFor(eventId) {
  return db.prepare(`
    SELECT p.id, p.name, p.role, p.system_role, p.active, eo.role_label, eo.assigned_at
    FROM event_organizers eo
    JOIN people p ON p.id = eo.person_id
    WHERE eo.event_id = ?
    ORDER BY p.name ASC
  `).all(eventId).map(row => ({
    ...row,
    active: Boolean(row.active)
  }))
}

export function listAdminEvents(actor) {
  requireAdmin(actor)
  const events = db.prepare(`
    SELECT e.*,
           COALESCE(p.name, '') AS primary_organizer_name,
           (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id = e.id AND r.status = 'registered') AS registered_count,
           (SELECT COUNT(*) FROM event_volunteers v WHERE v.event_id = e.id AND v.status = 'active') AS approved_volunteers,
           (SELECT COUNT(*) FROM tasks t WHERE t.event_id = e.id) AS task_count,
           (SELECT COUNT(*) FROM volunteer_issues i WHERE i.event_id = e.id AND i.status != 'resolved') AS open_issues_count
    FROM events e
    LEFT JOIN people p ON p.id = e.organizer_id
    ORDER BY e.day ASC, e.title ASC
  `).all()

  return events.map(ev => ({
    ...ev,
    registered_count: Number(ev.registered_count || 0),
    approved_volunteers: Number(ev.approved_volunteers || 0),
    task_count: Number(ev.task_count || 0),
    open_issues_count: Number(ev.open_issues_count || 0),
    organizers: eventOrganizersFor(ev.id)
  }))
}

export function getAdminEventDetail(eventId, actor) {
  requireAdmin(actor)
  const snapshot = getEvent(eventId, actor)
  const organizers = eventOrganizersFor(eventId)
  const approvedVolunteers = db.prepare(
    "SELECT COUNT(*) AS count FROM event_volunteers WHERE event_id = ? AND status = 'active'"
  ).get(eventId).count
  const openIssues = db.prepare(
    "SELECT COUNT(*) AS count FROM volunteer_issues WHERE event_id = ? AND status != 'resolved'"
  ).get(eventId).count

  return {
    ...snapshot,
    organizers,
    approved_volunteers: Number(approvedVolunteers || 0),
    open_issues_count: Number(openIssues || 0)
  }
}

export function listAdminOrganizers(actor) {
  requireAdmin(actor)
  const organizerAccounts = db.prepare(`
    SELECT p.id, p.name, COALESCE(a.email, '') AS email, p.role, p.system_role, p.department, p.active
    FROM people p
    LEFT JOIN accounts a ON a.person_id = p.id
    WHERE p.system_role = 'organizer'
    ORDER BY p.name ASC
  `).all().map(row => ({ ...row, active: Boolean(row.active) }))

  const eventsWithOrganizers = listAdminEvents(actor).map(ev => ({
    id: ev.id,
    title: ev.title,
    day: ev.day,
    status: ev.status,
    primary_organizer_id: ev.organizer_id || null,
    primary_organizer_name: ev.primary_organizer_name || '',
    organizers: ev.organizers
  }))

  return {
    organizer_accounts: organizerAccounts,
    events: eventsWithOrganizers
  }
}

export function grantEventOrganizer(eventId, actor, payload = {}) {
  requireAdmin(actor)
  const personId = typeof payload.person_id === 'string' ? payload.person_id.trim() : ''
  if (!personId) throw new PlannerError(400, 'Select an organizer account.')
  const roleLabel = optText(payload.role_label, 'Role label', 60, 'Event Organizer')

  return transaction(() => {
    const event = db.prepare('SELECT id FROM events WHERE id = ?').get(eventId)
    if (!event) throw new PlannerError(404, 'Event not found.')

    const person = db.prepare('SELECT id, system_role, active FROM people WHERE id = ?').get(personId)
    if (!person) throw new PlannerError(404, 'User account not found.')
    if (!person.active) throw new PlannerError(400, 'Cannot assign a deactivated account as an event organizer.')
    if (person.system_role !== 'organizer') {
      throw new PlannerError(400, 'Account must have the global organizer system role before granting event access.')
    }

    const now = new Date().toISOString()
    db.prepare(`
      INSERT INTO event_organizers (event_id, person_id, role_label, assigned_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(event_id, person_id) DO UPDATE SET role_label = excluded.role_label
    `).run(eventId, personId, roleLabel, now)

    return {
      event_id: eventId,
      organizers: eventOrganizersFor(eventId)
    }
  })
}

export function revokeEventOrganizer(eventId, actor, personId) {
  requireAdmin(actor)
  return transaction(() => {
    const event = db.prepare('SELECT id, organizer_id FROM events WHERE id = ?').get(eventId)
    if (!event) throw new PlannerError(404, 'Event not found.')

    const existing = db.prepare('SELECT 1 FROM event_organizers WHERE event_id = ? AND person_id = ?').get(eventId, personId)
    const isPrimary = event.organizer_id === personId
    if (!existing && !isPrimary) {
      throw new PlannerError(404, 'This user does not have organizer access to this event.')
    }

    db.prepare('DELETE FROM event_organizers WHERE event_id = ? AND person_id = ?').run(eventId, personId)
    if (isPrimary) {
      db.prepare('UPDATE events SET organizer_id = NULL WHERE id = ?').run(eventId)
    }

    return {
      event_id: eventId,
      revoked_person_id: personId,
      organizers: eventOrganizersFor(eventId)
    }
  })
}
