import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { db, ensureColumn, PlannerError, transaction } from './store.mjs'

export const SYSTEM_ROLES = Object.freeze(['student', 'organizer', 'admin'])

const sessionAge = 12 * 60 * 60
const cookieName = 'club_desk_session'
const minPasswordLength = 8
const maxPasswordLength = 128
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const hashToken = token => createHash('sha256').update(token).digest('hex')
const passwordHash = (password, salt) => scryptSync(password, salt, 64)

export function createPasswordRecord(password) {
  if (typeof password !== 'string' || password.length < minPasswordLength || password.length > maxPasswordLength || !password.trim()) {
    throw new PlannerError(400, `Password must be ${minPasswordLength}–${maxPasswordLength} characters.`)
  }
  const salt = randomBytes(16).toString('hex')
  return { salt, passwordHash: passwordHash(password, salt).toString('hex') }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    person_id TEXT PRIMARY KEY REFERENCES people(id), email TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL, password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES accounts(person_id),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_by_person ON sessions(person_id);
  CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions(expires_at);
`)
ensureColumn('accounts', 'created_at', "TEXT NOT NULL DEFAULT ''")

const accounts = db.prepare('INSERT OR IGNORE INTO accounts (person_id, email, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
transaction(() => {
  const people = db.prepare('SELECT id FROM people WHERE id NOT IN (SELECT person_id FROM accounts)').all()
  const now = new Date().toISOString()
  for (const { id } of people) {
    const salt = randomBytes(16).toString('hex')
    accounts.run(id, id + '@club.test', salt, passwordHash('clubdesk-demo', salt).toString('hex'), now)
  }
})

function createRateLimiter(limit, windowMs, message) {
  const hits = new Map()
  const prune = (key, cutoff) => {
    const recent = (hits.get(key) || []).filter(ts => ts > cutoff)
    if (recent.length) hits.set(key, recent)
    else hits.delete(key)
    return recent
  }
  return {
    check(key) {
      const cutoff = Date.now() - windowMs
      if (hits.size > 2000) {
        for (const entryKey of hits.keys()) prune(entryKey, cutoff)
      }
      if (prune(key, cutoff).length >= limit) {
        throw new PlannerError(429, message)
      }
    },
    hit(key) {
      const now = Date.now()
      const recent = prune(key, now - windowMs)
      recent.push(now)
      hits.set(key, recent)
    },
    clear(key) {
      hits.delete(key)
    }
  }
}

const loginIpLimiter = createRateLimiter(25, 15 * 60 * 1000, 'Too many login attempts. Please wait and try again.')
const loginAccountLimiter = createRateLimiter(8, 15 * 60 * 1000, 'Too many failed login attempts for this account. Please wait and try again.')
const registerLimiter = createRateLimiter(15, 15 * 60 * 1000, 'Too many registration attempts. Please wait and try again.')

function clientIp(request) {
  return request.socket?.remoteAddress || 'local'
}

function cookieToken(request) {
  return request.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1) || ''
}

function sessionCookie(token, age) {
  return cookieName + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + age
}

function toSafeUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    system_role: row.system_role,
    active: Boolean(row.active),
    department: row.department || '',
    year_label: row.year_label || '',
    skills: row.skills || ''
  }
}

function createSession(request, response, personId) {
  const token = randomBytes(32).toString('hex')
  transaction(() => {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?').run(Date.now(), hashToken(cookieToken(request)))
    db.prepare('INSERT INTO sessions (token_hash, person_id, expires_at) VALUES (?, ?, ?)').run(
      hashToken(token), personId, Date.now() + sessionAge * 1000
    )
  })
  response.setHeader('Set-Cookie', sessionCookie(token, sessionAge))
}

function cleanOptionalText(value, label, max) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new PlannerError(400, label + ' must be text.')
  const trimmed = value.trim()
  if (trimmed.length > max) throw new PlannerError(400, label + ' must be at most ' + max + ' characters.')
  return trimmed
}

function cleanRequiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new PlannerError(400, label + ' must be 1–' + max + ' characters.')
  }
  return value.trim()
}

export function hasSystemRole(actor, ...roles) {
  return Boolean(actor && actor.active !== false && actor.active !== 0 && roles.includes(actor.system_role))
}

export const isAdmin = actor => hasSystemRole(actor, 'admin')
export const isOrganizer = actor => hasSystemRole(actor, 'organizer', 'admin')

export function requireActiveActor(actor) {
  if (!actor) throw new PlannerError(401, 'Sign in to open Club Desk.')
  if (actor.active === false || actor.active === 0) throw new PlannerError(403, 'This account is disabled.')
}

export function requireSystemRole(actor, roles, message = 'You do not have permission to perform this action.') {
  requireActiveActor(actor)
  if (!roles.includes(actor.system_role)) throw new PlannerError(403, message)
}

export function requireOrganizer(actor) {
  requireSystemRole(actor, ['organizer', 'admin'], 'This action requires an organizer or admin.')
}

export function requireAdmin(actor) {
  requireSystemRole(actor, ['admin'], 'This action requires an administrator.')
}

export function requireSelfOrAdmin(actor, targetPersonId) {
  requireActiveActor(actor)
  if (actor.id !== targetPersonId && actor.system_role !== 'admin') {
    throw new PlannerError(403, 'You can only access your own account records.')
  }
}

export function isEventOrganizer(eventId, actor) {
  if (!isOrganizer(actor)) return false
  if (actor.system_role === 'admin') return true
  const event = db.prepare('SELECT id, organizer_id FROM events WHERE id = ?').get(eventId)
  if (!event) return false
  if (event.organizer_id === actor.id) return true
  return Boolean(db.prepare('SELECT 1 FROM event_organizers WHERE event_id = ? AND person_id = ?').get(eventId, actor.id))
}

export function requireEventOrganizer(eventId, actor) {
  requireOrganizer(actor)
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId)
  if (!event) throw new PlannerError(404, 'Event not found.')
  if (actor.system_role === 'admin' || event.organizer_id === actor.id) return event
  const assigned = db.prepare('SELECT 1 FROM event_organizers WHERE event_id = ? AND person_id = ?').get(eventId, actor.id)
  if (!assigned) throw new PlannerError(403, 'You do not have organizer permission for this event.')
  return event
}

function findSessionActor(request) {
  const token = cookieToken(request)
  if (!token) return null
  return db.prepare(`
    SELECT people.id, people.name, people.role, people.system_role, people.active,
           people.department, people.year_label, people.skills, accounts.email
    FROM sessions
    JOIN accounts ON sessions.person_id = accounts.person_id
    JOIN people ON accounts.person_id = people.id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).get(hashToken(token), Date.now()) || null
}

export function optionalActorFor(request) {
  const actor = findSessionActor(request)
  if (!actor || !actor.active) return null
  return toSafeUser(actor)
}

export function actorFor(request) {
  const actor = findSessionActor(request)
  if (!actor) throw new PlannerError(401, 'Sign in to open Club Desk.')
  if (!actor.active) {
    db.prepare('DELETE FROM sessions WHERE person_id = ?').run(actor.id)
    throw new PlannerError(401, 'This account is disabled.')
  }
  return toSafeUser(actor)
}

export function signIn(request, response, { email, password } = {}) {
  const ip = clientIp(request)
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
  loginIpLimiter.check(ip)
  if (normalizedEmail) loginAccountLimiter.check(ip + ':' + normalizedEmail)

  const account = normalizedEmail ? db.prepare(`
    SELECT accounts.person_id, accounts.email, accounts.salt, accounts.password_hash,
           people.id, people.name, people.role, people.system_role, people.active,
           people.department, people.year_label, people.skills
    FROM accounts
    JOIN people ON accounts.person_id = people.id
    WHERE accounts.email = ?
  `).get(normalizedEmail) : undefined

  const validPassword = typeof password === 'string' && password.length > 0 && password.length <= maxPasswordLength
  const attempted = passwordHash(validPassword ? password : '', account?.salt || 'demo-unrecognized')
  if (!account || !validPassword || !timingSafeEqual(attempted, Buffer.from(account.password_hash, 'hex'))) {
    loginIpLimiter.hit(ip)
    if (normalizedEmail) loginAccountLimiter.hit(ip + ':' + normalizedEmail)
    throw new PlannerError(401, 'Email or password is incorrect.')
  }
  if (!account.active) {
    throw new PlannerError(403, 'This account is disabled.')
  }
  if (normalizedEmail) loginAccountLimiter.clear(ip + ':' + normalizedEmail)
  createSession(request, response, account.person_id)
  return toSafeUser(account)
}

export function registerStudent(request, response, payload = {}) {
  const ip = clientIp(request)
  registerLimiter.check(ip)
  registerLimiter.hit(ip)

  const name = cleanRequiredText(payload.name, 'Full name', 80)
  const rawEmail = cleanRequiredText(payload.email, 'Email', 160).toLowerCase()
  if (!emailPattern.test(rawEmail)) {
    throw new PlannerError(400, 'Enter a valid email address.')
  }
  if (typeof payload.password !== 'string' || payload.password.length < minPasswordLength || payload.password.length > maxPasswordLength || !payload.password.trim()) {
    throw new PlannerError(400, 'Password must be 8–128 characters.')
  }
  const department = cleanOptionalText(payload.department, 'Department', 80)
  const yearLabel = cleanOptionalText(payload.year_label, 'Year', 40)
  const skills = cleanOptionalText(payload.skills, 'Skills', 280)

  const existing = db.prepare('SELECT 1 FROM accounts WHERE email = ?').get(rawEmail)
  if (existing) {
    throw new PlannerError(409, 'An account with this email already exists.')
  }

  const id = randomUUID()
  const salt = randomBytes(16).toString('hex')
  const hash = passwordHash(payload.password, salt).toString('hex')
  const now = new Date().toISOString()

  try {
    transaction(() => {
      db.prepare(`
        INSERT INTO people (id, name, role, responsibility, system_role, department, year_label, skills, active)
        VALUES (?, ?, 'Student', 'Campus event participant and volunteer.', 'student', ?, ?, ?, 1)
      `).run(id, name, department, yearLabel, skills)
      db.prepare(`
        INSERT INTO accounts (person_id, email, salt, password_hash, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(id, rawEmail, salt, hash, now)
    })
  } catch (error) {
    if (String(error?.message || '').includes('UNIQUE')) {
      throw new PlannerError(409, 'An account with this email already exists.')
    }
    throw error
  }

  createSession(request, response, id)
  return {
    id,
    name,
    email: rawEmail,
    role: 'Student',
    system_role: 'student',
    active: true,
    department,
    year_label: yearLabel,
    skills
  }
}

export function signOut(request, response) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(cookieToken(request)))
  response.setHeader('Set-Cookie', sessionCookie('', 0))
}
