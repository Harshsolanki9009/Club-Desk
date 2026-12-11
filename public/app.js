import {
  analyzeBudget,
  DEMO_VOLUNTEER_PROFILES,
  generateBudgetAllocations,
  generateLocalEventPlan,
  matchVolunteers,
  parseMeetingNotes,
  predictEventRisks
} from './demo-engine.js'

const byId = id => document.getElementById(id)
const editor = byId('editor')
const fields = byId('editor-fields')
const actions = byId('editor-actions')
const labels = { open: 'Open', blocked: 'Blocked', submitted: 'Awaiting review', approved: 'Approved' }
const volTaskLabels = { open: 'Open', in_progress: 'In progress', completed: 'Completed', blocked: 'Blocked' }
const appStatusCls = { pending: 'submitted', approved: 'approved', rejected: 'blocked', withdrawn: 'open' }
const issueStatusCls = { open: 'blocked', under_review: 'submitted', resolved: 'approved' }
const issueCategoryLabels = {
  absence: 'Absence / Unavailability',
  role_change: 'Role Change Request',
  task_delay: 'Task Delay',
  withdrawal: 'Withdrawal',
  coordination: 'Coordination Problem',
  shortage: 'Volunteer Shortage',
  other: 'Other'
}
const visibilityLabels = { draft: 'Draft', published: 'Published', archived: 'Archived' }
const ASSET_COVERS = [
  { value: '', label: 'Default category cover' },
  { value: '/assets/event-hackathon.jpg', label: 'Hackathon / Coding Sprint' },
  { value: '/assets/event-conference.jpg', label: 'Summit / Keynote Stage' },
  { value: '/assets/event-workshop.jpg', label: 'Team Workshop' },
  { value: '/assets/event-bootcamp.jpg', label: 'Web Dev Bootcamp' },
  { value: '/assets/event-robotics.jpg', label: 'Robotics & IoT Lab' },
  { value: '/assets/event-coding.jpg', label: 'Cyber Security / Code' },
  { value: '/assets/campus-hero.jpg', label: 'Acropolis Campus Hero' },
  { value: '/assets/campus-orientation.jpg', label: 'Acropolis Orientation' },
  { value: '/assets/campus-societies.jpg', label: 'Acropolis Societies' },
  { value: '/assets/campus-activity.jpg', label: 'Student Activities' },
  { value: '/assets/campus-sports.jpg', label: 'Campus Sports' }
]
const CATEGORY_FALLBACKS = {
  Hackathons: '/assets/event-hackathon.jpg',
  Hackathon: '/assets/event-hackathon.jpg',
  Workshops: '/assets/event-workshop.jpg',
  Workshop: '/assets/event-workshop.jpg',
  Seminars: '/assets/event-conference.jpg',
  'Technical Events': '/assets/campus-hero.jpg',
  Competitions: '/assets/campus-activity.jpg',
  Entrepreneurship: '/assets/campus-orientation.jpg',
  Webinars: '/assets/event-coding.jpg',
  Sports: '/assets/campus-sports.jpg',
  'Cultural Events': '/assets/campus-societies.jpg',
  Showcase: '/assets/campus-societies.jpg'
}
const DISCOVERY_CATEGORIES = [
  'Hackathons', 'Workshops', 'Technical Events', 'Seminars',
  'Entrepreneurship', 'Competitions', 'Webinars', 'Sports', 'Cultural Events'
]

const dayFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthYearFormat = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const displayDay = day => dayFormat.format(new Date(day))
const todayYmd = () => new Date().toLocaleDateString('en-CA')

let actor
let eventId
let snapshot
let view = 'board'
let save
let publicEvents = []
let activePublicEvent
let pendingEventId
let opsCache
let adminView = 'admin-overview'

// Calendar state
let calMode = 'month'
let calCursor = new Date()
let calSelectedYmd = todayYmd()

function node(tag, text, className) {
  const item = document.createElement(tag)
  if (text !== undefined) item.textContent = text
  if (className) item.className = className
  return item
}

function button(text, handler, className) {
  const item = node('button', text, className)
  item.type = 'button'
  item.addEventListener('click', handler)
  return item
}

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

function restartAnimation(el, className = 'swiss-view-enter') {
  if (!el || prefersReducedMotion()) return
  el.classList.remove(className)
  void el.offsetWidth
  el.classList.add(className)
}

function animateCountUp(el, target, { prefix = '', suffix = '', duration = 360 } = {}) {
  if (!el) return
  const endVal = Math.round(Number(target) || 0)
  if (prefersReducedMotion() || duration <= 0 || endVal === 0) {
    el.textContent = `${prefix}${endVal.toLocaleString('en-IN')}${suffix}`
    return
  }
  const start = performance.now()
  const step = now => {
    const t = Math.min(1, (now - start) / duration)
    const eased = 1 - Math.pow(1 - t, 3)
    const current = Math.round(endVal * eased)
    el.textContent = `${prefix}${current.toLocaleString('en-IN')}${suffix}`
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

function coverForEvent(event) {
  if (event.cover_image) return event.cover_image
  return CATEGORY_FALLBACKS[event.category] || '/assets/campus-hero.jpg'
}

function eventImage(src, alt) {
  const img = document.createElement('img')
  img.src = src || '/assets/campus-hero.jpg'
  img.alt = alt || 'Acropolis campus event'
  img.loading = 'lazy'
  img.addEventListener('error', () => {
    if (!img.dataset.fallbackApplied) {
      img.dataset.fallbackApplied = '1'
      img.src = '/assets/campus-hero.jpg'
    }
  })
  return img
}

async function api(path, data, method) {
  const reqMethod = method || (data === undefined ? 'GET' : 'POST')
  const init = { method: reqMethod }
  if (data !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(data)
  }
  const response = await fetch('/api/' + path, init)
  const payload = await response.json()
  if (!response.ok) {
    const error = new Error(payload.error)
    error.status = response.status
    if (error.status === 401 && path !== 'login' && path !== 'register' && path !== 'session') showLogin('signin')
    throw error
  }
  return payload
}

const canManage = () => ['organizer', 'admin'].includes(actor?.system_role) || ['Secretary', 'Event lead'].includes(actor?.role)

function hideAllSurfaces() {
  if (editor.open) editor.close()
  if (byId('assistant').open) byId('assistant').close()
  byId('portal').hidden = true
  byId('login').hidden = true
  byId('workspace').hidden = true
  byId('admin').hidden = true
  if (byId('preview-shell')) byId('preview-shell').hidden = true
  closeExploreMenu()
}

function setAuthMode(mode) {
  const isSignup = mode === 'signup'
  byId('tab-signin').setAttribute('aria-pressed', String(!isSignup))
  byId('tab-signup').setAttribute('aria-pressed', String(isSignup))
  byId('signin-pane').hidden = isSignup
  byId('signup-pane').hidden = !isSignup
  byId('login-error').textContent = ''
  byId('register-error').textContent = ''
}

function showLogin(mode = 'signin') {
  actor = undefined
  eventId = undefined
  snapshot = undefined
  hideAllSurfaces()
  byId('login').hidden = false
  byId('login-form').reset()
  byId('register-form').reset()
  setAuthMode(mode)
}

function syncPortalHeader() {
  const signedIn = Boolean(actor)
  const isStudent = actor?.system_role === 'student'
  byId('portal-signin').hidden = signedIn
  byId('portal-signup').hidden = signedIn
  byId('portal-signout').hidden = !signedIn
  byId('portal-user-badge').hidden = !signedIn
  byId('portal-user-badge').textContent = signedIn ? `${actor.name} (${actor.role})` : ''
  byId('nav-student-dashboard').hidden = !isStudent
  byId('nav-student-calendar').hidden = !isStudent
  byId('nav-my-registrations').hidden = !isStudent
  byId('nav-student-volunteer').hidden = !isStudent
  byId('nav-student-notifications').hidden = !isStudent
  byId('nav-student-profile').hidden = !isStudent
  byId('nav-workspace').hidden = !signedIn
  byId('nav-admin').hidden = actor?.system_role !== 'admin'
  byId('hero-calendar-btn').hidden = !isStudent
  byId('hero-signup-btn').hidden = signedIn
  renderExploreNavMenu()
}

function showPortalSection(section) {
  const map = {
    dashboard: 'student-dashboard-view',
    list: 'public-list-view',
    detail: 'public-detail-view',
    calendar: 'student-calendar-view',
    registrations: 'my-registrations-view',
    volunteer: 'student-volunteer-view',
    notifications: 'student-notifications-view',
    profile: 'student-profile-view'
  }
  for (const [key, id] of Object.entries(map)) {
    const el = byId(id)
    const show = section === key
    el.hidden = !show
    if (show) restartAnimation(el)
  }
  byId('nav-student-dashboard').setAttribute('aria-pressed', String(section === 'dashboard'))
  byId('nav-public-events').setAttribute('aria-pressed', String(section === 'list' || section === 'detail'))
  byId('nav-student-calendar').setAttribute('aria-pressed', String(section === 'calendar'))
  byId('nav-my-registrations').setAttribute('aria-pressed', String(section === 'registrations'))
  byId('nav-student-volunteer').setAttribute('aria-pressed', String(section === 'volunteer'))
  byId('nav-student-notifications').setAttribute('aria-pressed', String(section === 'notifications'))
  byId('nav-student-profile').setAttribute('aria-pressed', String(section === 'profile'))
}

function publicStatusPill(event) {
  if (event.my_registration?.status === 'registered') return { text: 'Registered', cls: 'approved' }
  if (event.registration_open) return { text: 'Open', cls: 'submitted' }
  if (event.registration_closed_reason === 'full') return { text: 'Event Full', cls: 'blocked' }
  return { text: 'Closed', cls: 'open' }
}

function deadlineIndicator(event) {
  const deadline = event.registration_deadline || event.day
  if (!deadline) return 'No deadline set'
  const diffMs = Date.parse(deadline + 'T00:00:00Z') - Date.parse(todayYmd() + 'T00:00:00Z')
  const days = Math.round(diffMs / 86400000)
  if (days < 0) return 'Registration closed'
  if (days === 0) return 'Closes today'
  if (days === 1) return 'Closes tomorrow'
  return `Closes in ${days} days`
}

function formatTimeRange(event) {
  if (event.start_time && event.end_time) return `${event.start_time} – ${event.end_time}`
  return event.start_time || 'Schedule TBA'
}

function buildEventCard(event, options = {}) {
  const card = node('article', undefined, 'event-card')
  const coverWrap = node('div', undefined, 'card-cover')
  coverWrap.append(
    eventImage(coverForEvent(event), event.title),
    node('span', displayDay(event.day), 'card-date-flag')
  )

  const body = node('div', undefined, 'card-body')
  const pills = node('div', undefined, 'detail-pills')
  const pill = publicStatusPill(event)
  pills.append(
    node('span', event.category || 'General', 'pill open'),
    node('span', pill.text, 'pill ' + pill.cls)
  )
  if (event.is_demo) pills.append(node('span', 'DEMO', 'pill demo-tag'))
  if (options.rank) pills.append(node('span', `#0${options.rank} Trending`, 'pill submitted'))

  const cap = Math.max(1, Number(event.capacity || 0))
  const fillPct = Math.min(100, Math.round((Number(event.registered_count || 0) / cap) * 100))
  const bar = node('div', undefined, 'seat-bar')
  const fill = node('span')
  fill.style.width = `${fillPct}%`
  bar.append(fill)

  const meta = node('div', undefined, 'card-meta')
  meta.append(
    node('span', `Venue: ${event.venue || 'Acropolis Campus'}`),
    node('span', `${formatTimeRange(event)} · ${deadlineIndicator(event)}`)
  )

  const foot = node('div', undefined, 'card-foot')
  foot.append(
    node('small', `${event.available_seats} / ${event.capacity} seats left`),
    button('View details', () => openPublicEvent(event.id).catch(reportPortal), 'quiet')
  )

  body.append(pills, node('h3', event.title), node('p', event.goal), bar, meta, foot)
  card.append(coverWrap, body)
  return card
}

function populateCategoryFilter(events) {
  const select = byId('public-category')
  const current = select.value
  const categories = [...new Set([...DISCOVERY_CATEGORIES, ...events.map(e => e.category).filter(Boolean)])]
  select.replaceChildren(node('option', 'All categories'))
  select.firstChild.value = ''
  for (const cat of categories) {
    const opt = node('option', cat)
    opt.value = cat
    select.append(opt)
  }
  select.value = categories.includes(current) ? current : ''
}

function renderDiscoveryPortal() {
  const query = byId('public-search').value.trim().toLowerCase()
  const category = byId('public-category').value
  const dateFilter = byId('public-date-filter').value
  const today = todayYmd()
  const in30 = new Date(Date.now() + 30 * 86400000).toLocaleDateString('en-CA')

  // Hero metrics
  const openSeats = publicEvents.reduce((sum, ev) => sum + Number(ev.available_seats || 0), 0)
  const categoriesCount = new Set(publicEvents.map(ev => ev.category).filter(Boolean)).size
  const openEventsCount = publicEvents.filter(ev => ev.registration_open).length
  byId('hero-stats').replaceChildren(
    (() => { const d = node('div', undefined, 'hero-stat'); d.append(node('strong', String(publicEvents.length)), node('span', 'Published Events')); return d })(),
    (() => { const d = node('div', undefined, 'hero-stat'); d.append(node('strong', String(openEventsCount)), node('span', 'Open Now')); return d })(),
    (() => { const d = node('div', undefined, 'hero-stat'); d.append(node('strong', String(openSeats)), node('span', 'Available Seats')); return d })(),
    (() => { const d = node('div', undefined, 'hero-stat'); d.append(node('strong', String(categoriesCount)), node('span', 'Disciplines')); return d })()
  )

  // Category strip
  const catCounts = new Map()
  for (const ev of publicEvents) {
    const c = ev.category || 'General'
    catCounts.set(c, (catCounts.get(c) || 0) + 1)
  }
  const stripCats = [...new Set([...DISCOVERY_CATEGORIES, ...catCounts.keys()])]
  byId('category-strip').replaceChildren(...stripCats.map(cat => {
    const btn = node('button', undefined, 'cat-tile')
    btn.type = 'button'
    btn.setAttribute('aria-pressed', String(category === cat))
    btn.append(node('strong', cat), node('small', String(catCounts.get(cat) || 0)))
    btn.addEventListener('click', () => {
      byId('public-category').value = category === cat ? '' : cat
      renderDiscoveryPortal()
      byId('discovery-anchor').scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
    return btn
  }))

  // Active filter check
  const hasFilter = Boolean(query || category || dateFilter)
  const filtered = publicEvents.filter(event => {
    if (category && event.category !== category) return false
    if (query && ![event.title, event.goal, event.venue, event.category].join(' ').toLowerCase().includes(query)) return false
    if (dateFilter === 'open' && !event.registration_open) return false
    if (dateFilter === '30d' && (event.day < today || event.day > in30)) return false
    if (dateFilter === '2026' && !event.day.startsWith('2026-')) return false
    if (dateFilter === '2027' && !event.day.startsWith('2027-')) return false
    return true
  })

  byId('filtered-results-block').hidden = !hasFilter
  if (hasFilter) {
    byId('filtered-count').textContent = `${filtered.length} result${filtered.length === 1 ? '' : 's'}`
    byId('filtered-events-grid').replaceChildren(...filtered.map(ev => buildEventCard(ev)))
    byId('public-empty').hidden = filtered.length > 0
    byId('public-empty').textContent = 'No published events match your current search or filters.'
  }

  // Featured (prioritize flagship demo or larger capacity events)
  const featured = [...publicEvents]
    .sort((a, b) => Number(b.capacity || 0) - Number(a.capacity || 0))
    .slice(0, 2)
  byId('featured-block').hidden = featured.length === 0
  byId('featured-events-grid').replaceChildren(...featured.map(ev => buildEventCard(ev)))

  // Trending (highest registrations / fill ratio)
  const trending = [...publicEvents]
    .sort((a, b) => (Number(b.registered_count || 0) - Number(a.registered_count || 0)) || (Number(b.capacity || 0) - Number(a.capacity || 0)))
    .slice(0, 3)
  byId('trending-block').hidden = trending.length === 0
  byId('trending-events-grid').replaceChildren(...trending.map((ev, idx) => buildEventCard(ev, { rank: idx + 1 })))

  // Upcoming chronological
  const upcoming = [...publicEvents].filter(ev => ev.day >= today).sort((a, b) => a.day.localeCompare(b.day))
  const upcomingSet = upcoming.length ? upcoming : publicEvents
  byId('public-events-grid').replaceChildren(...upcomingSet.map(ev => buildEventCard(ev)))

  // Recently added
  const recent = [...publicEvents]
    .sort((a, b) => String(b.created_at || b.day).localeCompare(String(a.created_at || a.day)))
    .slice(0, 3)
  byId('recent-block').hidden = recent.length === 0
  byId('recent-events-grid').replaceChildren(...recent.map(ev => buildEventCard(ev)))
}

function renderPublicDetail(event) {
  activePublicEvent = event
  const pill = publicStatusPill(event)
  const cover = byId('detail-cover')
  cover.src = coverForEvent(event)
  cover.alt = `${event.title} banner`
  cover.onerror = () => { cover.src = '/assets/campus-hero.jpg' }

  byId('detail-category').textContent = event.category || 'General'
  byId('detail-reg-pill').textContent = pill.text
  byId('detail-reg-pill').className = 'pill ' + pill.cls
  byId('detail-demo-pill').hidden = !event.is_demo
  byId('detail-title').textContent = event.title
  byId('detail-goal').textContent = event.goal
  byId('detail-day').textContent = displayDay(event.day)
  byId('detail-time').textContent = formatTimeRange(event)
  byId('detail-venue').textContent = event.venue || 'Acropolis Campus (TBA)'
  byId('detail-deadline').textContent = `${displayDay(event.registration_deadline || event.day)} (${deadlineIndicator(event)})`
  byId('detail-seats').textContent = `${event.available_seats} of ${event.capacity} seats available (${event.registered_count} registered)`

  const actionsBox = byId('detail-actions')
  actionsBox.replaceChildren()
  if (!actor) {
    actionsBox.append(
      button('Sign in to register', () => { pendingEventId = event.id; showLogin('signin') }, 'primary'),
      button('Create student account', () => { pendingEventId = event.id; showLogin('signup') })
    )
  } else if (actor.system_role === 'student') {
    if (event.my_registration?.status === 'registered') {
      actionsBox.append(button('Cancel registration', async () => {
        try {
          const res = await api('events/' + event.id + '/register', undefined, 'DELETE')
          byId('portal-notice').textContent = 'Registration cancelled.'
          if (res.event) renderPublicDetail(res.event)
          publicEvents = await api('public/events')
          renderDiscoveryPortal()
        } catch (error) { reportPortal(error) }
      }))
    } else if (!event.registration_open) {
      const closedBtn = button(event.registration_closed_reason === 'full' ? 'Event Full' : 'Registration Closed', () => {})
      closedBtn.disabled = true
      actionsBox.append(closedBtn)
    } else {
      actionsBox.append(button('Register for event', async () => {
        try {
          const res = await api('events/' + event.id + '/register', {})
          byId('portal-notice').textContent = 'You are registered for ' + event.title + '.'
          renderPublicDetail(res.event)
          publicEvents = await api('public/events')
          renderDiscoveryPortal()
        } catch (error) { reportPortal(error) }
      }, 'primary'))
    }
  } else {
    actionsBox.append(button('Open in Workspace', async () => {
      await openWorkspace(actor, event.id)
    }, 'primary'))
  }
  showPortalSection('detail')
}

async function openPublicEvent(id) {
  byId('portal-notice').textContent = ''
  const event = await api('public/events/' + id)
  renderPublicDetail(event)
}

// ---------------------------------------------------------------------------
// Student Dashboard, Calendar, Notifications & Profile
// ---------------------------------------------------------------------------

async function openStudentDashboard() {
  if (!actor || actor.system_role !== 'student') return
  byId('portal-notice').textContent = ''
  showPortalSection('dashboard')
  const [regs, vol] = await Promise.all([
    api('student/registrations'),
    api('student/volunteer-overview')
  ])
  const activeRegs = regs.filter(r => r.registration_status === 'registered')
  const openTasks = vol.tasks.filter(t => t.status !== 'completed')
  const openIssues = vol.issues.filter(i => i.status !== 'resolved')

  byId('sd-welcome').textContent = `${actor.name} · ${actor.department || 'AITR Student'}`
  const metric = (title, value, sub) => {
    const a = node('article', undefined, 'metric')
    a.append(node('h2', title), node('strong', String(value)), node('span', sub))
    return a
  }
  byId('sd-metrics').replaceChildren(
    metric('Registered events', activeRegs.length, 'Active signups'),
    metric('Volunteer apps', vol.applications.length, `${vol.assignments.length} approved role(s)`),
    metric('Volunteer tasks', openTasks.length, `${vol.tasks.length} total assigned`),
    metric('Reported issues', openIssues.length, `${vol.issues.length} total submitted`)
  )

  const upcoming = activeRegs.sort((a, b) => a.event.day.localeCompare(b.event.day)).slice(0, 5)
  byId('sd-upcoming-list').replaceChildren(...upcoming.map(entry => {
    const li = node('li', undefined, 'record-row')
    const left = node('div')
    left.append(
      node('strong', entry.event.title),
      node('p', `${displayDay(entry.event.day)} · ${formatTimeRange(entry.event)} · ${entry.event.venue || 'Acropolis Campus'}`)
    )
    const right = node('div', undefined, 'record-actions')
    right.append(
      node('span', 'Registered', 'pill approved'),
      button('View event', () => openPublicEvent(entry.event.id).catch(reportPortal), 'quiet')
    )
    li.append(left, right)
    return li
  }))
  byId('sd-upcoming-empty').hidden = upcoming.length > 0
  byId('sd-upcoming-empty').textContent = 'You have no upcoming registered events. Explore the portal to register.'
}

async function openStudentCalendar() {
  if (!actor || actor.system_role !== 'student') return
  byId('portal-notice').textContent = ''
  showPortalSection('calendar')
  publicEvents = await api('public/events')
  renderCalendar()
}

function calendarFilteredEvents() {
  const filter = byId('cal-filter').value
  const today = todayYmd()
  return publicEvents.filter(ev => {
    const isReg = ev.my_registration?.status === 'registered'
    if (filter === 'registered') return isReg
    if (filter === 'upcoming') return ev.day >= today
    if (filter === 'completed') return ev.day < today
    return true
  })
}

function toYmdUTC(date) {
  return date.toISOString().slice(0, 10)
}

function renderCalendar() {
  const events = calendarFilteredEvents()
  const byDate = new Map()
  for (const ev of events) {
    if (!byDate.has(ev.day)) byDate.set(ev.day, [])
    byDate.get(ev.day).push(ev)
  }
  const today = todayYmd()
  byId('cal-mode-month').setAttribute('aria-pressed', String(calMode === 'month'))
  byId('cal-mode-week').setAttribute('aria-pressed', String(calMode === 'week'))
  byId('cal-month-grid').hidden = calMode !== 'month'
  byId('cal-week-grid').hidden = calMode !== 'week'

  const year = calCursor.getUTCFullYear()
  const month = calCursor.getUTCMonth()

  if (calMode === 'month') {
    byId('cal-title').textContent = monthYearFormat.format(new Date(Date.UTC(year, month, 1)))
    const grid = byId('cal-month-grid')
    grid.replaceChildren()
    for (const wd of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
      grid.append(node('div', wd, 'cal-weekday'))
    }
    const firstOfMonth = new Date(Date.UTC(year, month, 1))
    const offset = (firstOfMonth.getUTCDay() + 6) % 7
    const start = new Date(Date.UTC(year, month, 1 - offset))

    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(start.getTime() + i * 86400000)
      const ymd = toYmdUTC(cellDate)
      const isOutside = cellDate.getUTCMonth() !== month
      const cell = node('div', undefined, 'cal-cell' + (isOutside ? ' outside' : '') + (ymd === today ? ' today' : '') + (ymd === calSelectedYmd ? ' selected' : ''))
      cell.append(node('span', String(cellDate.getUTCDate()), 'cal-day-num'))

      const dayEvents = byDate.get(ymd) || []
      for (const ev of dayEvents.slice(0, 3)) {
        const isReg = ev.my_registration?.status === 'registered'
        const chip = button((isReg ? '✓ ' : '') + ev.title, e => {
          e.stopPropagation()
          openPublicEvent(ev.id).catch(reportPortal)
        }, 'cal-chip ' + (isReg ? 'registered' : 'available'))
        chip.title = ev.title
        cell.append(chip)
      }
      if (dayEvents.length > 3) {
        cell.append(node('small', `+${dayEvents.length - 3} more`))
      }
      cell.addEventListener('click', () => {
        calSelectedYmd = ymd
        renderCalendar()
      })
      grid.append(cell)
    }
  } else {
    const base = new Date(Date.UTC(calCursor.getUTCFullYear(), calCursor.getUTCMonth(), calCursor.getUTCDate()))
    const offset = (base.getUTCDay() + 6) % 7
    const monday = new Date(base.getTime() - offset * 86400000)
    const sunday = new Date(monday.getTime() + 6 * 86400000)
    byId('cal-title').textContent = `${displayDay(toYmdUTC(monday))} – ${displayDay(toYmdUTC(sunday))}`

    const weekGrid = byId('cal-week-grid')
    weekGrid.replaceChildren()
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday.getTime() + i * 86400000)
      const ymd = toYmdUTC(d)
      const col = node('div', undefined, 'cal-week-col' + (ymd === today ? ' today' : ''))
      col.append(node('strong', `${names[i]} · ${d.getUTCDate()}`))
      const dayEvents = byDate.get(ymd) || []
      if (!dayEvents.length) {
        col.append(node('small', 'No events'))
      } else {
        for (const ev of dayEvents) {
          const isReg = ev.my_registration?.status === 'registered'
          const chip = button((isReg ? '✓ ' : '') + ev.title, () => openPublicEvent(ev.id).catch(reportPortal), 'cal-chip ' + (isReg ? 'registered' : 'available'))
          col.append(chip)
        }
      }
      col.addEventListener('click', () => {
        calSelectedYmd = ymd
        renderSelectedDayPanel(byDate)
      })
      weekGrid.append(col)
    }
  }

  renderSelectedDayPanel(byDate)
}

function renderSelectedDayPanel(byDate) {
  byId('cal-selected-date-title').textContent = `Schedule · ${displayDay(calSelectedYmd)}`
  const dayEvents = byDate.get(calSelectedYmd) || []
  byId('cal-day-events').replaceChildren(...dayEvents.map(ev => {
    const isReg = ev.my_registration?.status === 'registered'
    const li = node('li', undefined, 'record-row')
    const info = node('div')
    info.append(
      node('strong', ev.title),
      node('p', `${ev.category || 'General'} · ${formatTimeRange(ev)} · ${ev.venue || 'Acropolis Campus'}`)
    )
    const right = node('div', undefined, 'record-actions')
    right.append(
      node('span', isReg ? 'Registered' : 'Not registered', 'pill ' + (isReg ? 'approved' : 'submitted')),
      button('Details', () => openPublicEvent(ev.id).catch(reportPortal), 'quiet')
    )
    li.append(info, right)
    return li
  }))
  byId('cal-day-empty').hidden = dayEvents.length > 0
  byId('cal-day-empty').textContent = 'No events scheduled for this date under the selected filter.'
}

async function openMyRegistrations() {
  if (!actor || actor.system_role !== 'student') return
  byId('portal-notice').textContent = ''
  showPortalSection('registrations')
  const rows = await api('student/registrations')
  const list = byId('my-registrations-list')
  list.replaceChildren(...rows.map(entry => {
    const item = node('li', undefined, 'record-row')
    const info = node('div')
    const statusText = entry.registration_status === 'registered' ? 'Registered' : 'Cancelled'
    const statusCls = entry.registration_status === 'registered' ? 'approved' : 'blocked'
    info.append(
      node('strong', entry.event.title),
      node('p', `${displayDay(entry.event.day)} · ${entry.event.venue || 'Acropolis Campus'} · Registered ${displayDay(entry.registered_at)}`)
    )
    const right = node('div', undefined, 'record-actions')
    right.append(node('span', statusText, 'pill ' + statusCls))
    if (entry.event.status === 'published') {
      right.append(button('View event', () => openPublicEvent(entry.event.id).catch(reportPortal), 'quiet'))
    }
    if (entry.registration_status === 'registered') {
      right.append(button('Cancel', async () => {
        try {
          await api('events/' + entry.event.id + '/register', undefined, 'DELETE')
          byId('portal-notice').textContent = 'Registration cancelled for ' + entry.event.title + '.'
          await openMyRegistrations()
        } catch (error) { reportPortal(error) }
      }, 'quiet'))
    }
    item.append(info, right)
    return item
  }))
  byId('my-reg-empty').hidden = rows.length > 0
  byId('my-reg-empty').textContent = 'You have not registered for any events yet.'
}

async function openStudentVolunteerView() {
  if (!actor || actor.system_role !== 'student') return
  byId('portal-notice').textContent = ''
  showPortalSection('volunteer')
  const data = await api('student/volunteer-overview')
  const appByEvent = new Map(data.applications.filter(a => ['pending', 'approved'].includes(a.status)).map(a => [a.event_id, a]))
  const volByEvent = new Map(data.assignments.map(v => [v.event_id, v]))

  byId('sv-eligible-list').replaceChildren(...data.registered_events.map(ev => {
    const item = node('li', undefined, 'record-row')
    const info = node('div')
    info.append(
      node('strong', ev.title),
      node('p', `${displayDay(ev.day)} · ${ev.venue || 'Acropolis Campus'}`)
    )
    const right = node('div', undefined, 'record-actions')
    const activeVol = volByEvent.get(ev.id)
    const activeApp = appByEvent.get(ev.id)
    if (activeVol) {
      right.append(node('span', activeVol.assigned_role ? `Volunteer: ${activeVol.assigned_role}` : 'Approved Volunteer', 'pill approved'))
    } else if (activeApp) {
      right.append(node('span', `Application: ${activeApp.status}`, 'pill ' + appStatusCls[activeApp.status]))
    } else if (ev.status === 'published') {
      right.append(button('Apply as volunteer', () => {
        const roles = ev.volunteer_roles || []
        setupEditor(`Volunteer for ${ev.title}`, [
          field('Preferred team / role', 'preferred_role', {
            type: roles.length ? 'select' : 'text',
            value: roles[0] || '',
            choices: roles.map(r => ({ value: r, label: r }))
          }),
          field('Skills or relevant experience', 'skills', { max: 280, value: actor.skills || '' }),
          field('Availability', 'availability', { max: 160, placeholder: 'e.g. Full day 9 AM – 5 PM' }),
          field('Short motivation', 'motivation', { type: 'textarea', max: 500 })
        ], 'Submit application', async values => {
          await api('events/' + ev.id + '/volunteer-applications', values)
          byId('portal-notice').textContent = 'Volunteer application submitted for ' + ev.title + '.'
          await openStudentVolunteerView()
          return { handled: true }
        })
      }, 'primary'))
    }
    item.append(info, right)
    return item
  }))
  byId('sv-eligible-empty').hidden = data.registered_events.length > 0
  byId('sv-eligible-empty').textContent = 'Register for an upcoming event first to apply as a volunteer.'

  byId('sv-applications-list').replaceChildren(...data.applications.map(app => {
    const item = node('li', undefined, 'record-row')
    const info = node('div')
    info.append(
      node('strong', `${app.event_title} · Preferred: ${app.preferred_role}`),
      node('p', `Availability: ${app.availability} · Applied ${displayDay(app.created_at)}`),
      ...(app.decision_note ? [node('p', `Organizer note: ${app.decision_note}`)] : []),
      ...(app.assigned_role ? [node('p', `Assigned role: ${app.assigned_role}`)] : [])
    )
    const right = node('div', undefined, 'record-actions')
    right.append(node('span', app.status, 'pill ' + (appStatusCls[app.status] || 'open')))
    if (app.status === 'pending') {
      right.append(button('Withdraw', async () => {
        try {
          await api('volunteer-applications/' + app.id + '/withdraw', {})
          byId('portal-notice').textContent = 'Volunteer application withdrawn.'
          await openStudentVolunteerView()
        } catch (error) { reportPortal(error) }
      }, 'quiet'))
    }
    item.append(info, right)
    return item
  }))
  byId('sv-apps-empty').hidden = data.applications.length > 0
  byId('sv-apps-empty').textContent = 'You have not submitted any volunteer applications yet.'

  byId('sv-assignments-list').replaceChildren(...data.assignments.map(v => {
    const item = node('li', undefined, 'record-row')
    const info = node('div')
    info.append(
      node('strong', `${v.event_title} · ${v.assigned_role || 'Role pending organizer assignment'}`),
      node('p', `${displayDay(v.event_day)} · Shift: ${v.shift_time || 'To be announced'}`),
      ...(v.assignment_note ? [node('p', `Note: ${v.assignment_note}`)] : [])
    )
    item.append(info, node('span', v.source === 'manual' ? 'Added by organizer' : 'Approved application', 'pill approved'))
    return item
  }))
  byId('sv-assign-empty').hidden = data.assignments.length > 0
  byId('sv-assign-empty').textContent = 'No approved volunteer assignments yet.'

  byId('sv-tasks-list').replaceChildren(...data.tasks.map(t => {
    const item = node('li', undefined, 'record-row')
    const info = node('div')
    info.append(
      node('strong', `${t.event_title} · ${t.title}`),
      node('p', `${t.description || 'No description'} · Due ${t.due}`),
      ...(t.notes ? [node('p', `Notes: ${t.notes}`)] : [])
    )
    const right = node('div', undefined, 'record-actions')
    right.append(
      node('span', volTaskLabels[t.status] || t.status, 'pill ' + (t.status === 'completed' ? 'approved' : (t.status === 'blocked' ? 'blocked' : 'open'))),
      button('Update status', () => {
        setupEditor(`Update task: ${t.title}`, [
          field('Status', 'status', {
            type: 'select',
            value: t.status,
            choices: [
              { value: 'open', label: 'Open' },
              { value: 'in_progress', label: 'In progress' },
              { value: 'completed', label: 'Completed' },
              { value: 'blocked', label: 'Blocked' }
            ]
          }),
          field('Progress or blocker notes', 'notes', { type: 'textarea', max: 1000, value: t.notes || '', required: false })
        ], 'Save status', async values => {
          await api('volunteer-tasks/' + t.id, values, 'PATCH')
          byId('portal-notice').textContent = 'Volunteer task updated.'
          await openStudentVolunteerView()
          return { handled: true }
        })
      }, 'quiet')
    )
    item.append(info, right)
    return item
  }))
  byId('sv-tasks-empty').hidden = data.tasks.length > 0
  byId('sv-tasks-empty').textContent = 'No volunteer tasks assigned to you yet.'

  byId('sv-issues-list').replaceChildren(...data.issues.map(issue => {
    const item = node('li', undefined, 'record-row')
    const info = node('div')
    info.append(
      node('strong', `${issue.event_title} · ${issueCategoryLabels[issue.category] || issue.category} (${issue.priority})`),
      node('p', issue.description),
      ...(issue.resolution_note ? [node('p', `Resolution: ${issue.resolution_note}`)] : [])
    )
    const right = node('div', undefined, 'record-actions')
    right.append(node('span', issue.status.replace('_', ' '), 'pill ' + (issueStatusCls[issue.status] || 'open')))
    item.append(info, right)
    return item
  }))
  byId('sv-issues-empty').hidden = data.issues.length > 0
  byId('sv-issues-empty').textContent = 'You have not reported any issues.'

  byId('sv-report-issue').onclick = () => {
    const eventMap = new Map()
    for (const ev of data.registered_events) eventMap.set(ev.id, ev.title)
    for (const v of data.assignments) eventMap.set(v.event_id, v.event_title)
    const choices = [...eventMap.entries()].map(([id, title]) => ({ value: id, label: title }))
    if (!choices.length) {
      byId('portal-notice').textContent = 'Register for an event before reporting an issue.'
      return
    }
    setupEditor('Report an event issue', [
      field('Event', 'event_id', { type: 'select', value: choices[0].value, choices }),
      field('Category', 'category', {
        type: 'select',
        value: 'coordination',
        choices: Object.entries(issueCategoryLabels).map(([value, label]) => ({ value, label }))
      }),
      field('Priority', 'priority', {
        type: 'select',
        value: 'medium',
        choices: [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
          { value: 'urgent', label: 'Urgent' }
        ]
      }),
      field('Description', 'description', { type: 'textarea', max: 1000 })
    ], 'Submit issue', async values => {
      const { event_id: targetId, ...rest } = values
      await api('events/' + targetId + '/issues', rest)
      byId('portal-notice').textContent = 'Issue reported to event organizers.'
      await openStudentVolunteerView()
      return { handled: true }
    })
  }
}

async function openStudentNotifications() {
  if (!actor || actor.system_role !== 'student') return
  byId('portal-notice').textContent = ''
  showPortalSection('notifications')
  const [vol, regs] = await Promise.all([
    api('student/volunteer-overview'),
    api('student/registrations')
  ])
  const items = []
  for (const t of vol.tasks) {
    if (t.status !== 'completed') {
      items.push({
        title: `Task ${t.status === 'blocked' ? 'Blocked' : 'Assigned'}: ${t.title}`,
        body: `${t.event_title} · Due ${t.due}`,
        cls: t.status === 'blocked' ? 'blocked' : 'submitted',
        tag: t.status.replace('_', ' ')
      })
    }
  }
  for (const app of vol.applications) {
    items.push({
      title: `Volunteer application (${app.status}): ${app.event_title}`,
      body: app.decision_note || `Preferred role: ${app.preferred_role}`,
      cls: appStatusCls[app.status] || 'open',
      tag: app.status
    })
  }
  for (const iss of vol.issues) {
    items.push({
      title: `Issue (${iss.status.replace('_', ' ')}): ${iss.event_title}`,
      body: iss.resolution_note || iss.description,
      cls: issueStatusCls[iss.status] || 'open',
      tag: iss.priority
    })
  }
  for (const r of regs.filter(x => x.registration_status === 'registered')) {
    items.push({
      title: `Confirmed Registration: ${r.event.title}`,
      body: `${displayDay(r.event.day)} · ${r.event.venue || 'Acropolis Campus'}`,
      cls: 'approved',
      tag: 'Registered'
    })
  }
  byId('notif-list').replaceChildren(...items.map(n => {
    const li = node('li', undefined, 'record-row')
    const left = node('div')
    left.append(node('strong', n.title), node('p', n.body))
    li.append(left, node('span', n.tag, 'pill ' + n.cls))
    return li
  }))
  byId('notif-empty').hidden = items.length > 0
  byId('notif-empty').textContent = 'No operational notifications yet.'
}

function openStudentProfile() {
  if (!actor || actor.system_role !== 'student') return
  byId('portal-notice').textContent = ''
  showPortalSection('profile')
  const pairs = [
    ['Full name', actor.name],
    ['Email', actor.email || '—'],
    ['Display role', actor.role],
    ['System role', actor.system_role],
    ['Department', actor.department || 'Not set'],
    ['Academic year', actor.year_label || 'Not set'],
    ['Skills', actor.skills || 'Not set'],
    ['Account status', actor.active ? 'Active' : 'Inactive']
  ]
  byId('profile-details').replaceChildren(...pairs.map(([k, v]) => {
    const wrap = node('div', undefined, 'kv-item')
    wrap.append(node('dt', k), node('dd', String(v)))
    return wrap
  }))
}

async function openPortal(detailEventId) {
  hideAllSurfaces()
  byId('portal').hidden = false
  byId('portal-notice').textContent = ''
  syncPortalHeader()
  byId('portal-skeleton').hidden = false
  try {
    publicEvents = await api('public/events')
  } finally {
    byId('portal-skeleton').hidden = true
  }
  populateCategoryFilter(publicEvents)
  renderDiscoveryPortal()
  if (detailEventId) await openPublicEvent(detailEventId)
  else showPortalSection('list')
}

async function handleAuthenticated(person) {
  actor = person
  if (pendingEventId) {
    const targetId = pendingEventId
    pendingEventId = undefined
    try {
      await openPortal(targetId)
      return
    } catch (error) {
      reportPortal(error)
    }
  }
  if (person.system_role === 'admin') await openAdminDashboard()
  else if (person.system_role === 'student') await openPortal()
  else await openWorkspace(person)
}

// ---------------------------------------------------------------------------
// Organizer Workspace
// ---------------------------------------------------------------------------

async function openWorkspace(person, preferredEventId) {
  actor = person
  hideAllSurfaces()
  byId('workspace').hidden = false
  byId('event-board').hidden = true
  byId('notice').textContent = ''
  byId('account-name').textContent = actor.name
  byId('account-role').textContent = actor.role
  byId('avatar').textContent = actor.name[0]
  byId('open-admin-dashboard').hidden = actor.system_role !== 'admin'
  byId('new-event').hidden = !canManage()
  byId('new-task').hidden = true
  byId('edit-event').hidden = true
  byId('views').querySelector('[data-view="registrations"]').hidden = true
  renderSidebarUpcoming('#ws-upcoming-list')
  const events = await api('events')
  if (!events.length) return
  const targetId = preferredEventId && events.some(e => e.id === preferredEventId) ? preferredEventId : events[0].id
  await selectEvent(targetId, events)
}

function renderNavigation(events) {
  byId('event-list').replaceChildren(...events.map(event => {
    const item = button(event.title, () => selectEvent(event.id, events).catch(report))
    if (event.id === eventId) item.setAttribute('aria-current', 'true')
    item.append(node('small', `${displayDay(event.day)} · ${visibilityLabels[event.status] || event.status}`))
    return item
  }))
}

async function selectEvent(id, events, data) {
  eventId = id
  renderNavigation(events)
  byId('notice').textContent = ''
  byId('task-search').value = ''
  byId('task-filter').value = ''
  byId('event-board').hidden = true
  showView('board')
  const next = data || await api('events/' + id)
  if (eventId !== id) return
  render(next)
  byId('event-board').hidden = false
}

function showView(next) {
  view = next
  for (const tab of byId('views').querySelectorAll('button')) {
    const active = tab.dataset.view === view
    tab.setAttribute('aria-pressed', String(active))
    const panel = byId(tab.dataset.view)
    panel.hidden = !active
    if (active) restartAnimation(panel)
  }
  const canEditThisEvent = canManage() && snapshot?.event?.can_manage_event !== false
  if (view === 'registrations' && canEditThisEvent && eventId) loadEventRegistrations(eventId).catch(report)
  if (view === 'volunteers' && canEditThisEvent && eventId) loadVolunteerOps(eventId).catch(report)
  if (view === 'attendance' && canEditThisEvent && eventId) loadAttendanceView(eventId).catch(report)
  if (view === 'issues' && canEditThisEvent && eventId) loadEventIssues(eventId).catch(report)
  if (view === 'analytics' && canEditThisEvent && eventId) loadEventAnalytics(eventId).catch(report)
}

async function loadAttendanceView(id) {
  const [regsData, vols] = await Promise.all([
    api('events/' + id + '/registrations'),
    api('events/' + id + '/volunteers')
  ])
  if (eventId !== id) return
  const rows = [
    ...vols.filter(v => v.status === 'active').map(v => ({
      name: v.name,
      type: 'Approved Volunteer',
      meta: v.assigned_role || 'Role pending',
      status: 'Rostered (QR Pending)'
    })),
    ...regsData.registrations.filter(r => r.status === 'registered').map(r => ({
      name: r.name,
      type: 'Registered Student',
      meta: [r.department, r.year_label].filter(Boolean).join(' · ') || 'Student',
      status: 'Registered (QR Pending)'
    }))
  ]
  byId('attendance-rows').replaceChildren(...rows.map(r => {
    const tr = node('tr')
    const st = node('td')
    st.append(node('span', r.status, 'pill soon-tag'))
    tr.append(node('td', r.name), node('td', r.type), node('td', r.meta), st)
    return tr
  }))
  if (!rows.length) {
    const tr = node('tr')
    const td = node('td', 'No registered attendees or approved volunteers yet.')
    td.colSpan = 4
    tr.append(td)
    byId('attendance-rows').replaceChildren(tr)
  }
}

async function loadEventAnalytics(id) {
  const [ops, regsData] = await Promise.all([
    api('events/' + id + '/operations'),
    api('events/' + id + '/registrations')
  ])
  if (eventId !== id) return
  const m = ops.metrics
  const ev = snapshot.event
  const cap = Math.max(1, Number(ev.capacity || 0))
  const seatPct = Math.min(100, Math.round((regsData.summary.registered_count / cap) * 100))
  const volTarget = Math.max(1, Number(m.volunteer_target || m.approved_volunteers || 1))
  const volPct = m.volunteer_target ? Math.min(100, Math.round((m.approved_volunteers / volTarget) * 100)) : 0
  const taskTotal = Math.max(1, m.tasks_total)
  const taskPct = m.tasks_total ? Math.round((m.tasks_completed / taskTotal) * 100) : 0
  const issueTotal = m.issues_open + m.issues_resolved
  const issuePct = issueTotal ? Math.round((m.issues_resolved / issueTotal) * 100) : 100

  const rows = [
    ['Registration Seat Fill', `${regsData.summary.registered_count} / ${ev.capacity} (${seatPct}%)`, seatPct],
    ['Volunteer Requirement Coverage', m.volunteer_target ? `${m.approved_volunteers} / ${m.volunteer_target} (${volPct}%)` : `${m.approved_volunteers} assigned (no target set)`, volPct],
    ['Volunteer Task Completion', `${m.tasks_completed} / ${m.tasks_total} (${taskPct}%)`, taskPct],
    ['Issue Resolution Rate', `${m.issues_resolved} / ${issueTotal} resolved (${issuePct}%)`, issuePct]
  ]
  byId('event-analytics-bars').replaceChildren(...rows.map(([label, rightText, pct]) => {
    const row = node('div', undefined, 'bar-row')
    const lbl = node('div', undefined, 'bar-label')
    lbl.append(node('span', label), node('strong', rightText))
    const track = node('div', undefined, 'bar-track')
    const fill = node('div', undefined, 'bar-fill')
    fill.style.width = `${pct}%`
    track.append(fill)
    row.append(lbl, track)
    return row
  }))
}

async function loadVolunteerOps(id) {
  const [ops, apps, vols, tasks] = await Promise.all([
    api('events/' + id + '/operations'),
    api('events/' + id + '/volunteer-applications' + (byId('vol-app-filter').value ? '?status=' + encodeURIComponent(byId('vol-app-filter').value) : '')),
    api('events/' + id + '/volunteers'),
    api('events/' + id + '/volunteer-tasks')
  ])
  if (eventId !== id) return
  opsCache = { ops, vols }
  const m = ops.metrics
  const metricCard = (title, val, sub) => {
    const art = node('article', undefined, 'metric')
    art.append(node('h2', title), node('strong', String(val)), node('span', sub))
    return art
  }
  byId('ops-metrics').replaceChildren(
    metricCard('Pending applications', m.applications_pending, `${m.applications_rejected} rejected`),
    metricCard('Approved volunteers', m.approved_volunteers, m.volunteer_target ? `Target: ${m.volunteer_target}` : 'No target set'),
    metricCard('Remaining needed', m.remaining_volunteers, m.volunteer_target ? `${m.approved_volunteers} / ${m.volunteer_target} filled` : 'Configure target below'),
    metricCard('Blocked / overdue tasks', `${m.tasks_blocked} / ${m.tasks_overdue}`, `${m.tasks_completed} / ${m.tasks_total} completed`),
    metricCard('Open issues', m.issues_open, `${m.issues_resolved} resolved`)
  )

  const roleEntries = Object.entries(m.volunteers_by_role)
  const rolesBox = byId('ops-roles-summary')
  rolesBox.replaceChildren(
    ...(roleEntries.length
      ? roleEntries.map(([role, count]) => node('span', `${role}: ${count}`, 'role-chip'))
      : [node('span', 'No active volunteers assigned to roles yet.', 'reg-summary')])
  )

  const rolesList = ops.event.volunteer_roles || []
  byId('edit-vol-settings').onclick = () => {
    setupEditor('Configure volunteer roles & target', [
      field('Total required volunteers', 'volunteer_target', { type: 'number', value: ops.event.volunteer_target ?? 0 }),
      field('Available volunteer roles (comma-separated)', 'volunteer_roles', { type: 'textarea', value: rolesList.join(', '), max: 800 })
    ], 'Save settings', async values => {
      await api('events/' + id + '/volunteer-settings', values, 'PATCH')
      await loadVolunteerOps(id)
      return { handled: true }
    })
  }

  byId('vol-applications-list').replaceChildren(...apps.map(app => {
    const item = node('li', undefined, 'record-row')
    const info = node('div')
    info.append(
      node('strong', `${app.name} (${app.department || 'Dept N/A'} · ${app.year_label || 'Year N/A'})`),
      node('p', `Preferred: ${app.preferred_role} · Skills: ${app.skills} · Availability: ${app.availability}`),
      node('p', `Motivation: ${app.motivation}`),
      ...(app.decision_note ? [node('p', `Decision note: ${app.decision_note}`)] : [])
    )
    const right = node('div', undefined, 'record-actions')
    right.append(node('span', app.status, 'pill ' + (appStatusCls[app.status] || 'open')))
    if (app.status === 'pending') {
      right.append(
        button('Approve', () => {
          setupEditor(`Approve ${app.name}`, [
            field('Decision note (optional)', 'decision_note', { type: 'textarea', max: 500, required: false }),
            field('Assign role now (optional)', 'assigned_role', {
              type: 'select',
              value: '',
              required: false,
              choices: [{ value: '', label: 'Assign later' }, ...rolesList.map(r => ({ value: r, label: r }))]
            })
          ], 'Approve volunteer', async values => {
            await api('volunteer-applications/' + app.id + '/decide', { ...values, decision: 'approved' })
            await loadVolunteerOps(id)
            return { handled: true }
          })
        }, 'primary'),
        button('Reject', () => {
          setupEditor(`Reject ${app.name}`, [
            field('Decision note (optional)', 'decision_note', { type: 'textarea', max: 500, required: false })
          ], 'Reject application', async values => {
            await api('volunteer-applications/' + app.id + '/decide', { ...values, decision: 'rejected' })
            await loadVolunteerOps(id)
            return { handled: true }
          })
        }, 'quiet')
      )
    }
    item.append(info, right)
    return item
  }))
  byId('vol-apps-empty').hidden = apps.length > 0
  byId('vol-apps-empty').textContent = 'No volunteer applications match this filter.'

  byId('volunteers-table-body').replaceChildren(...vols.map(v => {
    const row = node('tr')
    const nameCell = node('td')
    nameCell.append(node('strong', v.name), node('small', [v.department, v.year_label].filter(Boolean).join(' · ') || 'Student'))
    const statusCell = node('td')
    statusCell.append(node('span', v.status, 'pill ' + (v.status === 'active' ? 'approved' : 'blocked')))
    const actionCell = node('td', undefined, 'record-actions')
    if (v.status === 'active') {
      actionCell.append(
        button('Assign / Edit', () => {
          setupEditor(`Assign role & shift: ${v.name}`, [
            field('Assigned role', 'assigned_role', {
              type: 'select',
              value: v.assigned_role || '',
              required: false,
              choices: [{ value: '', label: 'Unassigned' }, ...rolesList.map(r => ({ value: r, label: r }))]
            }),
            field('Shift / time (optional)', 'shift_time', { max: 80, value: v.shift_time || '', required: false }),
            field('Assignment notes (optional)', 'assignment_note', { type: 'textarea', max: 300, value: v.assignment_note || '', required: false })
          ], 'Save assignment', async values => {
            await api('volunteers/' + v.id, values, 'PATCH')
            await loadVolunteerOps(id)
            return { handled: true }
          })
        }, 'quiet'),
        button('Remove', () => {
          setupEditor(`Remove volunteer: ${v.name}`, [
            field('Reason for removal', 'reason', { type: 'textarea', max: 300 })
          ], 'Confirm removal', async values => {
            await api('volunteers/' + v.id + '/remove', values)
            await loadVolunteerOps(id)
            return { handled: true }
          })
        }, 'quiet')
      )
    } else if (v.removal_reason) {
      actionCell.append(node('small', `Removed: ${v.removal_reason}`))
    }
    row.append(
      nameCell,
      node('td', v.assigned_role || 'Unassigned'),
      node('td', v.shift_time || '—'),
      node('td', v.source === 'manual' ? 'Manual' : 'Application'),
      statusCell,
      actionCell
    )
    return row
  }))
  byId('volunteers-empty').hidden = vols.length > 0
  byId('volunteers-empty').textContent = 'No volunteers added to this event yet.'

  byId('manual-add-vol').onclick = async () => {
    const candidates = await api('events/' + id + '/volunteer-candidates')
    if (!candidates.length) {
      byId('notice').textContent = 'No registered students available to add (only registered students not yet volunteering can be added).'
      return
    }
    setupEditor('Manually add volunteer', [
      field('Registered student', 'student_id', {
        type: 'select',
        value: candidates[0].id,
        choices: candidates.map(c => ({ value: c.id, label: `${c.name} (${[c.department, c.year_label].filter(Boolean).join(', ') || 'Student'})` }))
      }),
      field('Assigned role (optional)', 'assigned_role', {
        type: 'select',
        value: '',
        required: false,
        choices: [{ value: '', label: 'Assign later' }, ...rolesList.map(r => ({ value: r, label: r }))]
      }),
      field('Shift / time (optional)', 'shift_time', { max: 80, required: false }),
      field('Assignment note (optional)', 'assignment_note', { type: 'textarea', max: 300, required: false }),
      field('I confirm adding this registered student as an approved volunteer', 'confirmed', { type: 'checkbox' })
    ], 'Add volunteer', async values => {
      await api('events/' + id + '/volunteers', { ...values, confirmed: Boolean(values.confirmed) })
      await loadVolunteerOps(id)
      return { handled: true }
    })
  }

  const activeVols = vols.filter(v => v.status === 'active')
  byId('new-vol-task').onclick = () => {
    if (!activeVols.length) {
      byId('notice').textContent = 'Approve or manually add a volunteer before assigning volunteer tasks.'
      return
    }
    setupEditor('Assign volunteer task', [
      field('Assign to volunteer', 'student_id', {
        type: 'select',
        value: activeVols[0].student_id,
        choices: activeVols.map(v => ({ value: v.student_id, label: `${v.name} (${v.assigned_role || 'Unassigned'})` }))
      }),
      field('Task title', 'title', { max: 120 }),
      field('Description (optional)', 'description', { type: 'textarea', max: 500, required: false }),
      field('Due date', 'due', { type: 'date', value: snapshot.event.day }),
      field('Notes (optional)', 'notes', { max: 500, required: false })
    ], 'Assign task', async values => {
      await api('events/' + id + '/volunteer-tasks', values)
      await loadVolunteerOps(id)
      return { handled: true }
    })
  }

  byId('vol-tasks-table-body').replaceChildren(...tasks.map(t => {
    const row = node('tr')
    const statusCell = node('td')
    statusCell.append(node('span', volTaskLabels[t.status] || t.status, 'pill ' + (t.status === 'completed' ? 'approved' : (t.status === 'blocked' ? 'blocked' : 'open'))))
    const actCell = node('td')
    actCell.append(button('Update', () => {
      setupEditor(`Update volunteer task: ${t.title}`, [
        field('Assign to volunteer', 'student_id', {
          type: 'select',
          value: t.student_id,
          choices: activeVols.map(v => ({ value: v.student_id, label: `${v.name} (${v.assigned_role || 'Unassigned'})` }))
        }),
        field('Status', 'status', {
          type: 'select',
          value: t.status,
          choices: [
            { value: 'open', label: 'Open' },
            { value: 'in_progress', label: 'In progress' },
            { value: 'completed', label: 'Completed' },
            { value: 'blocked', label: 'Blocked' }
          ]
        }),
        field('Due date', 'due', { type: 'date', value: String(t.due).slice(0, 10) }),
        field('Notes', 'notes', { type: 'textarea', max: 1000, value: t.notes || '', required: false })
      ], 'Save task', async values => {
        await api('volunteer-tasks/' + t.id, values, 'PATCH')
        await loadVolunteerOps(id)
        return { handled: true }
      })
    }, 'quiet'))
    row.append(
      node('td', t.title),
      node('td', t.volunteer_name),
      node('td', t.due),
      statusCell,
      actCell
    )
    return row
  }))
  byId('vol-tasks-empty').hidden = tasks.length > 0
  byId('vol-tasks-empty').textContent = 'No volunteer tasks created for this event yet.'
}

async function loadEventIssues(id) {
  const issues = await api('events/' + id + '/issues')
  if (eventId !== id) return
  const openCount = issues.filter(i => i.status !== 'resolved').length
  const resolvedCount = issues.filter(i => i.status === 'resolved').length
  byId('issues-summary').textContent = `${openCount} open / in review · ${resolvedCount} resolved`
  byId('issues-list').replaceChildren(...issues.map(issue => {
    const item = node('li', undefined, 'record-row')
    const info = node('div')
    info.append(
      node('strong', `${issueCategoryLabels[issue.category] || issue.category} · Priority: ${issue.priority}`),
      node('p', `Reported by ${issue.reporter_name} (${[issue.reporter_department, issue.reporter_year].filter(Boolean).join(', ') || 'Member'}) · ${displayDay(issue.created_at)}`),
      node('p', issue.description),
      ...(issue.resolution_note ? [node('p', `Resolution note: ${issue.resolution_note}`)] : [])
    )
    const right = node('div', undefined, 'record-actions')
    right.append(
      node('span', issue.status.replace('_', ' '), 'pill ' + (issueStatusCls[issue.status] || 'open')),
      button('Review / Resolve', () => {
        setupEditor('Manage issue', [
          field('Priority', 'priority', {
            type: 'select',
            value: issue.priority,
            choices: [
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
              { value: 'urgent', label: 'Urgent' }
            ]
          }),
          field('Status', 'status', {
            type: 'select',
            value: issue.status,
            choices: [
              { value: 'open', label: 'Open' },
              { value: 'under_review', label: 'Under review' },
              { value: 'resolved', label: 'Resolved' }
            ]
          }),
          field('Resolution note', 'resolution_note', { type: 'textarea', max: 1000, value: issue.resolution_note || '', required: false })
        ], 'Update issue', async values => {
          await api('issues/' + issue.id, values, 'PATCH')
          await loadEventIssues(id)
          return { handled: true }
        })
      }, 'quiet')
    )
    item.append(info, right)
    return item
  }))
  byId('issues-empty').hidden = issues.length > 0
  byId('issues-empty').textContent = 'No issues have been reported for this event.'
}

async function loadEventRegistrations(id) {
  const data = await api('events/' + id + '/registrations')
  if (eventId !== id) return
  const { summary, registrations } = data
  byId('reg-summary').textContent = `${summary.registered_count} registered · ${summary.available_seats} / ${summary.capacity} seats left · ${summary.cancelled_count} cancelled`
  byId('registration-rows').replaceChildren(...registrations.map(reg => {
    const row = node('tr')
    row.append(
      node('td', reg.name),
      node('td', reg.department || '—'),
      node('td', reg.year_label || '—'),
      node('td', displayDay(reg.registered_at)),
      (() => {
        const cell = node('td')
        const pillCls = reg.status === 'registered' ? 'approved' : 'blocked'
        cell.append(node('span', reg.status === 'registered' ? 'Registered' : 'Cancelled', 'pill ' + pillCls))
        return cell
      })()
    )
    return row
  }))
  byId('reg-empty').hidden = registrations.length > 0
  byId('reg-empty').textContent = 'No students have registered for this event yet.'
}

function render(data) {
  snapshot = data
  const { event, tasks, people, activity, progress, status } = data
  const canEditThisEvent = canManage() && event.can_manage_event !== false
  byId('edit-event').hidden = !canEditThisEvent
  byId('new-task').hidden = !canEditThisEvent
  byId('ask-ai').hidden = actor?.system_role === 'organizer' && event.can_manage_event === false
  for (const v of ['registrations', 'volunteers', 'attendance', 'issues', 'analytics']) {
    byId('views').querySelector(`[data-view="${v}"]`).hidden = !canEditThisEvent
  }
  byId('event-title').textContent = event.title
  byId('event-date').textContent = displayDay(event.day)
  byId('goal').textContent = event.goal
  byId('event-status').textContent = status
  byId('event-status').className = 'pill ' + (status === 'Ready' ? 'approved' : 'open')
  const vis = event.status || 'published'
  byId('event-visibility').textContent = visibilityLabels[vis] || vis
  byId('event-visibility').className = 'pill ' + (vis === 'published' ? 'approved' : (vis === 'archived' ? 'blocked' : 'submitted'))
  byId('event-meta-line').textContent = [
    event.category || 'General',
    event.venue || 'Venue TBA',
    formatTimeRange(event),
    `${event.registered_count || 0}/${event.capacity ?? 50} registered`
  ].join(' · ')
  byId('progress').textContent = progress + '%'
  byId('progress-bar').value = progress
  byId('progress-bar').setAttribute('aria-label', 'Event readiness')
  const counts = Object.fromEntries(Object.keys(labels).map(s => [s, tasks.filter(task => task.status === s).length]))
  byId('approved').textContent = counts.approved + ' / ' + tasks.length
  byId('review').textContent = counts.submitted
  byId('blocked').textContent = counts.blocked
  byId('people').replaceChildren(...people.map(person => {
    const item = node('li')
    item.append(node('strong', person.name + ' · ' + person.role), node('p', person.responsibility))
    return item
  }))
  byId('activity').replaceChildren(...activity.map(entry => {
    const item = node('li')
    item.append(node('strong', entry.name + ' · ' + entry.action + ' · ' + entry.title))
    if (entry.note) item.append(node('p', entry.note))
    const time = node('time', displayDay(entry.created_at))
    time.dateTime = entry.created_at
    item.append(time)
    return item
  }))
  if (!activity.length) byId('activity').append(node('li', 'Event activity will appear here.'))
  renderTasks()
  if (view === 'registrations' && canEditThisEvent) loadEventRegistrations(event.id).catch(report)
  if (view === 'volunteers' && canEditThisEvent) loadVolunteerOps(event.id).catch(report)
  if (view === 'attendance' && canEditThisEvent) loadAttendanceView(event.id).catch(report)
  if (view === 'issues' && canEditThisEvent) loadEventIssues(event.id).catch(report)
  if (view === 'analytics' && canEditThisEvent) loadEventAnalytics(event.id).catch(report)
}

function renderTasks() {
  if (!snapshot) return
  const { tasks, people } = snapshot
  const filter = byId('task-filter').value
  const query = byId('task-search').value.trim().toLowerCase()
  const ownerNames = new Map(people.map(person => [person.id, person.name]))
  const matches = tasks.filter(task => {
    const statusMatch = !filter || (filter === 'mine' ? task.owner_id === actor.id : task.status === filter)
    return statusMatch && (task.title + ' ' + (ownerNames.get(task.owner_id) || '')).toLowerCase().includes(query)
  })
  byId('tasks').replaceChildren(...matches.map(task => {
    const row = node('tr')
    const title = node('td')
    title.append(node('strong', task.title))
    if (task.essential) title.append(node('small', 'Essential'))
    const owner = node('td', ownerNames.get(task.owner_id) || 'Unassigned')
    const due = node('td', displayDay(task.due))
    const status = node('td')
    status.append(node('span', labels[task.status], 'pill ' + task.status))
    const details = node('td')
    const open = button('Open', () => showTask(task), 'quiet')
    open.setAttribute('aria-label', 'Open task ' + task.title)
    details.append(open)
    row.append(title, owner, due, status, details)
    return row
  }))
  byId('empty').hidden = matches.length > 0
  byId('empty').textContent = tasks.length ? 'No tasks match these filters.' : 'This event has no tasks yet.'
}

function field(label, name, options = {}) {
  const { type = 'text', value = '', max, required = true, choices = [], placeholder = '' } = options
  const wrapper = node('label', label)
  let input
  if (type === 'select') {
    input = node('select')
    for (const choice of choices) {
      const opt = node('option', choice.label)
      opt.value = choice.value
      input.append(opt)
    }
  } else {
    input = node(type === 'textarea' ? 'textarea' : 'input')
    if (type !== 'textarea') input.type = type
    if (placeholder) input.placeholder = placeholder
  }
  input.name = name
  input.value = String(value ?? '')
  input.required = required
  if (max && type !== 'select') input.maxLength = max
  wrapper.append(input)
  return wrapper
}

function eventFields(defaults = {}) {
  return [
    field('Event name', 'title', { max: 90, value: defaults.title || '' }),
    field('Event date', 'day', { type: 'date', value: defaults.day || '' }),
    field('Event goal', 'goal', { type: 'textarea', max: 280, value: defaults.goal || '' }),
    field('Visibility', 'status', {
      type: 'select',
      value: defaults.status || 'draft',
      choices: [
        { value: 'draft', label: 'Draft (hidden from public)' },
        { value: 'published', label: 'Published (visible on portal)' },
        { value: 'archived', label: 'Archived (hidden from public)' }
      ]
    }),
    field('Category', 'category', { max: 50, value: defaults.category || 'General', required: false }),
    field('Cover image', 'cover_image', {
      type: 'select',
      value: defaults.cover_image || '',
      required: false,
      choices: ASSET_COVERS
    }),
    field('Venue', 'venue', { max: 140, value: defaults.venue || '', required: false }),
    field('Start time (HH:MM)', 'start_time', { type: 'time', value: defaults.start_time || '', required: false }),
    field('End time (HH:MM)', 'end_time', { type: 'time', value: defaults.end_time || '', required: false }),
    field('Capacity', 'capacity', { type: 'number', value: defaults.capacity ?? 50, required: false }),
    field('Registration deadline', 'registration_deadline', { type: 'date', value: defaults.registration_deadline || '', required: false })
  ]
}

function setupEditor(title, contents, submitLabel, onSave) {
  byId('editor-title').textContent = title
  byId('editor-error').textContent = ''
  fields.replaceChildren(...contents)
  actions.replaceChildren(button(onSave ? 'Cancel' : 'Close', () => editor.close()))
  save = onSave
  if (onSave) {
    const submit = node('button', submitLabel, 'primary')
    submit.type = 'submit'
    actions.append(submit)
  }
  if (!editor.open) editor.showModal()
}

function showTask(task) {
  const person = snapshot.people.find(person => person.id === task.owner_id)
  const summary = [
    node('p', [labels[task.status], person?.name || 'Unassigned', 'Due ' + displayDay(task.due)].join(' · '), 'task-meta'),
    node('p', task.note || 'No update yet.', 'task-note')
  ]
  setupEditor(task.title, summary)
  if (task.status === 'approved') return
  const edit = (label, action, controls = [], ready = label) => {
    fields.append(button(label, () => setupEditor(task.title, [...summary, ...controls], ready, async values => {
      return api('tasks/' + task.id, { ...values, action })
    }), 'task-action'))
  }
  if (task.owner_id === actor.id && task.status !== 'submitted') {
    edit('Submit work', 'submitted', [field('Evidence link or note', 'note', { type: 'textarea', max: 1000 })], 'Submit for review')
    edit(task.status === 'blocked' ? 'Update blocker' : 'Mark blocked', 'blocked', [
      field('What is blocking this task?', 'note', { type: 'textarea', max: 1000, value: task.status === 'blocked' ? task.note : '' })
    ], 'Save blocker')
  }
}

function report(error) {
  byId('notice').textContent = error.message
}

function reportPortal(error) {
  byId('portal-notice').textContent = error.message
}

function reportAdmin(error) {
  byId('admin-notice').textContent = error.message
}

// ---------------------------------------------------------------------------
// Admin Console
// ---------------------------------------------------------------------------

async function openAdminDashboard(section = 'admin-overview') {
  if (actor?.system_role !== 'admin') return
  hideAllSurfaces()
  byId('admin').hidden = false
  byId('admin-notice').textContent = ''
  byId('admin-account-name').textContent = actor.name
  byId('admin-account-role').textContent = actor.role
  byId('admin-avatar').textContent = actor.name[0]
  renderSidebarUpcoming('#admin-upcoming-list')
  await showAdminSection(section)
}

async function showAdminSection(section) {
  adminView = section
  for (const btn of byId('admin-nav').querySelectorAll('button')) {
    const active = btn.dataset.adminView === adminView
    btn.setAttribute('aria-pressed', String(active))
    const panel = byId(btn.dataset.adminView)
    panel.hidden = !active
    if (active) restartAnimation(panel)
  }
  byId('admin-notice').textContent = ''
  if (adminView === 'admin-overview') await loadAdminOverview()
  else if (adminView === 'admin-users') await loadAdminUsers()
  else if (adminView === 'admin-organizers') await loadAdminOrganizers()
  else if (adminView === 'admin-events') await loadAdminEvents()
  else if (adminView === 'admin-analytics') await loadAdminAnalytics()
}

async function loadAdminOverview() {
  const data = await api('admin/overview')
  const m = data.metrics
  const card = (title, val, sub) => {
    const art = node('article', undefined, 'metric')
    art.append(node('h2', title), node('strong', String(val)), node('span', sub))
    return art
  }
  byId('admin-metrics').replaceChildren(
    card('Student accounts', m.total_students, 'Registered students'),
    card('Organizer accounts', m.total_organizers, `${m.total_admins} admin account(s)`),
    card('Active accounts', m.total_active_accounts, `${m.total_inactive_accounts} inactive`),
    card('Published / Draft events', `${m.events_published} / ${m.events_draft}`, `${m.events_archived} archived`),
    card('Event registrations', m.total_registrations, 'Active student signups'),
    card('Approved volunteers', m.total_approved_volunteers, 'Active across events')
  )
  byId('admin-recent-activity').replaceChildren(...data.recent_activity.map(entry => {
    const item = node('li')
    item.append(
      node('strong', `${entry.event_title} · ${entry.actor_name} · ${entry.action} · ${entry.task_title}`),
      ...(entry.note ? [node('p', entry.note)] : []),
      node('time', displayDay(entry.created_at))
    )
    return item
  }))
  byId('admin-activity-empty').hidden = data.recent_activity.length > 0
  byId('admin-activity-empty').textContent = 'No event activity recorded yet.'
}

async function loadAdminUsers() {
  const params = new URLSearchParams()
  const q = byId('admin-user-search').value.trim()
  const role = byId('admin-user-role').value
  const active = byId('admin-user-status').value
  if (q) params.set('q', q)
  if (role) params.set('role', role)
  if (active !== '') params.set('active', active)
  const qs = params.toString()
  const users = await api('admin/users' + (qs ? '?' + qs : ''))
  byId('admin-users-body').replaceChildren(...users.map(u => {
    const row = node('tr')
    const userCell = node('td')
    userCell.append(
      node('strong', u.name),
      node('small', [u.department, u.year_label].filter(Boolean).join(' · ') || u.role)
    )
    const roleCell = node('td')
    const roleCls = u.system_role === 'admin' ? 'approved' : (u.system_role === 'organizer' ? 'submitted' : 'open')
    roleCell.append(node('span', `${u.system_role} (${u.role})`, 'pill ' + roleCls))

    const statusCell = node('td')
    statusCell.append(node('span', u.active ? 'Active' : 'Inactive', 'pill ' + (u.active ? 'approved' : 'blocked')))

    const actionsCell = node('td', undefined, 'record-actions')
    actionsCell.append(button(u.active ? 'Deactivate' : 'Activate', async () => {
      try {
        await api(`admin/users/${u.id}/status`, { active: !u.active }, 'PATCH')
        byId('admin-notice').textContent = `${u.name} is now ${!u.active ? 'active' : 'inactive'}.`
        await loadAdminUsers()
      } catch (error) { reportAdmin(error) }
    }, 'quiet'))
    if (u.system_role !== 'admin') {
      const nextRole = u.system_role === 'organizer' ? 'student' : 'organizer'
      actionsCell.append(button(u.system_role === 'organizer' ? 'Set student' : 'Make organizer', async () => {
        try {
          await api(`admin/users/${u.id}/role`, { system_role: nextRole }, 'PATCH')
          byId('admin-notice').textContent = `${u.name} updated to ${nextRole}.`
          await loadAdminUsers()
        } catch (error) { reportAdmin(error) }
      }, 'quiet'))
    }
    row.append(userCell, node('td', u.email || '—'), roleCell, statusCell, actionsCell)
    return row
  }))
  byId('admin-users-empty').hidden = users.length > 0
  byId('admin-users-empty').textContent = 'No accounts match the current filters.'
}

async function loadAdminOrganizers() {
  const data = await api('admin/organizers')
  const evSelect = byId('grant-event-select')
  const prevEv = evSelect.value
  evSelect.replaceChildren(...data.events.map(ev => {
    const opt = node('option', `${ev.title} (${ev.status})`)
    opt.value = ev.id
    return opt
  }))
  if (data.events.some(e => e.id === prevEv)) evSelect.value = prevEv

  const personSelect = byId('grant-person-select')
  const activeOrgs = data.organizer_accounts.filter(o => o.active)
  personSelect.replaceChildren(...activeOrgs.map(o => {
    const opt = node('option', `${o.name} (${o.email || o.role})`)
    opt.value = o.id
    return opt
  }))
  if (!activeOrgs.length) {
    const opt = node('option', 'No active organizer accounts')
    opt.value = ''
    personSelect.append(opt)
  }

  byId('admin-org-events').replaceChildren(...data.events.map(ev => {
    const item = node('li')
    item.append(node('strong', `${ev.title} · ${displayDay(ev.day)} (${ev.status})`))
    const chips = node('div', undefined, 'admin-org-chips')
    if (ev.organizers.length) {
      for (const org of ev.organizers) {
        const chip = node('span', `${org.name} · ${org.role_label}`, 'admin-org-chip')
        chip.append(button('Revoke', async () => {
          try {
            await api(`admin/events/${ev.id}/organizers/${org.id}`, undefined, 'DELETE')
            byId('admin-notice').textContent = `Revoked organizer access for ${org.name} on ${ev.title}.`
            await loadAdminOrganizers()
          } catch (error) { reportAdmin(error) }
        }, 'quiet'))
        chips.append(chip)
      }
    } else {
      chips.append(node('span', 'No organizers assigned to this event.', 'reg-summary'))
    }
    item.append(chips)
    return item
  }))
  byId('admin-orgs-empty').hidden = data.events.length > 0
  byId('admin-orgs-empty').textContent = 'No events exist yet.'
}

async function loadAdminEvents() {
  const events = await api('admin/events')
  byId('admin-events-body').replaceChildren(...events.map(ev => {
    const row = node('tr')
    const titleCell = node('td')
    titleCell.append(node('strong', ev.title), node('small', ev.category || 'General'))

    const dateVenueCell = node('td')
    dateVenueCell.append(node('span', displayDay(ev.day)), node('small', ev.venue || 'Venue TBA'))

    const statusCell = node('td')
    const visCls = ev.status === 'published' ? 'approved' : (ev.status === 'archived' ? 'blocked' : 'submitted')
    statusCell.append(node('span', visibilityLabels[ev.status] || ev.status, 'pill ' + visCls))

    const orgNames = ev.organizers.map(o => o.name).join(', ') || ev.primary_organizer_name || 'Unassigned'
    const actCell = node('td', undefined, 'record-actions')
    actCell.append(
      button('View details', () => showAdminEventDetail(ev.id).catch(reportAdmin), 'quiet'),
      button('Workspace', () => openWorkspace(actor, ev.id).catch(reportAdmin), 'quiet')
    )

    row.append(
      titleCell,
      dateVenueCell,
      statusCell,
      node('td', orgNames),
      node('td', `${ev.registered_count} / ${ev.capacity}`),
      node('td', `${ev.approved_volunteers} / ${ev.volunteer_target || 0}`),
      actCell
    )
    return row
  }))
  byId('admin-events-empty').hidden = events.length > 0
  byId('admin-events-empty').textContent = 'No events found.'
}

async function loadAdminAnalytics() {
  const [ov, events] = await Promise.all([
    api('admin/overview'),
    api('admin/events')
  ])
  const m = ov.metrics
  const totalUsers = Math.max(1, m.total_students + m.total_organizers + m.total_admins)
  const totalCap = Math.max(1, events.reduce((s, e) => s + Number(e.capacity || 0), 0))
  const totalVolTarget = Math.max(1, events.reduce((s, e) => s + Number(e.volunteer_target || 0), 0))
  const activePct = Math.round((m.total_active_accounts / totalUsers) * 100)
  const seatPct = Math.min(100, Math.round((m.total_registrations / totalCap) * 100))
  const volPct = Math.min(100, Math.round((m.total_approved_volunteers / totalVolTarget) * 100))
  const pubTotal = Math.max(1, m.events_published + m.events_draft + m.events_archived)
  const pubPct = Math.round((m.events_published / pubTotal) * 100)

  const rows = [
    ['Account Activation Rate', `${m.total_active_accounts} / ${totalUsers} active (${activePct}%)`, activePct],
    ['Published Event Ratio', `${m.events_published} / ${pubTotal} published (${pubPct}%)`, pubPct],
    ['Campus Seat Utilization', `${m.total_registrations} / ${totalCap} seats (${seatPct}%)`, seatPct],
    ['Volunteer Target Fulfillment', `${m.total_approved_volunteers} / ${totalVolTarget} volunteers (${volPct}%)`, volPct]
  ]
  byId('admin-analytics-bars').replaceChildren(...rows.map(([label, rightText, pct]) => {
    const row = node('div', undefined, 'bar-row')
    const lbl = node('div', undefined, 'bar-label')
    lbl.append(node('span', label), node('strong', rightText))
    const track = node('div', undefined, 'bar-track')
    const fill = node('div', undefined, 'bar-fill')
    fill.style.width = `${pct}%`
    track.append(fill)
    row.append(lbl, track)
    return row
  }))
}

async function showAdminEventDetail(id) {
  const detail = await api('admin/events/' + id)
  const ev = detail.event
  const orgNames = detail.organizers.map(o => `${o.name} (${o.role_label})`).join(', ') || 'None assigned'
  setupEditor(ev.title, [
    node('p', `${visibilityLabels[ev.status] || ev.status} · ${displayDay(ev.day)} · ${ev.venue || 'Venue TBA'}`, 'task-meta'),
    node('p', ev.goal, 'task-note'),
    node('p', `Organizers: ${orgNames}`),
    node('p', `Registrations: ${ev.registered_count} / ${ev.capacity} · Approved volunteers: ${detail.approved_volunteers} / ${ev.volunteer_target || 0}`),
    node('p', `Planning readiness: ${detail.progress}% (${detail.tasks.length} tasks) · Open issues: ${detail.open_issues_count}`)
  ])
}

// ---------------------------------------------------------------------------
// Event Listeners
// ---------------------------------------------------------------------------

byId('portal-signin').addEventListener('click', () => { pendingEventId = undefined; showLogin('signin') })
byId('portal-signup').addEventListener('click', () => { pendingEventId = undefined; showLogin('signup') })
byId('hero-signup-btn').addEventListener('click', () => { pendingEventId = undefined; showLogin('signup') })
byId('hero-calendar-btn').addEventListener('click', () => openStudentCalendar().catch(reportPortal))
byId('back-to-portal').addEventListener('click', () => { pendingEventId = undefined; openPortal().catch(reportPortal) })
byId('open-public-portal').addEventListener('click', () => openPortal().catch(report))
byId('open-admin-dashboard').addEventListener('click', () => openAdminDashboard().catch(report))

byId('nav-student-dashboard').addEventListener('click', () => openStudentDashboard().catch(reportPortal))
byId('nav-public-events').addEventListener('click', () => openPortal().catch(reportPortal))
byId('nav-student-calendar').addEventListener('click', () => openStudentCalendar().catch(reportPortal))
byId('nav-my-registrations').addEventListener('click', () => openMyRegistrations().catch(reportPortal))
byId('nav-student-volunteer').addEventListener('click', () => openStudentVolunteerView().catch(reportPortal))
byId('nav-student-notifications').addEventListener('click', () => openStudentNotifications().catch(reportPortal))
byId('nav-student-profile').addEventListener('click', openStudentProfile)
byId('nav-workspace').addEventListener('click', () => openWorkspace(actor).catch(reportPortal))
byId('nav-admin').addEventListener('click', () => openAdminDashboard().catch(reportPortal))

byId('sd-go-explore').addEventListener('click', () => openPortal().catch(reportPortal))
byId('sd-go-calendar').addEventListener('click', () => openStudentCalendar().catch(reportPortal))
byId('sd-go-volunteer').addEventListener('click', () => openStudentVolunteerView().catch(reportPortal))
byId('sd-go-workspace').addEventListener('click', () => openWorkspace(actor).catch(reportPortal))

byId('cal-prev').addEventListener('click', () => {
  if (calMode === 'month') calCursor = new Date(Date.UTC(calCursor.getUTCFullYear(), calCursor.getUTCMonth() - 1, 1))
  else calCursor = new Date(calCursor.getTime() - 7 * 86400000)
  renderCalendar()
})
byId('cal-next').addEventListener('click', () => {
  if (calMode === 'month') calCursor = new Date(Date.UTC(calCursor.getUTCFullYear(), calCursor.getUTCMonth() + 1, 1))
  else calCursor = new Date(calCursor.getTime() + 7 * 86400000)
  renderCalendar()
})
byId('cal-today').addEventListener('click', () => {
  calCursor = new Date()
  calSelectedYmd = todayYmd()
  renderCalendar()
})
byId('cal-filter').addEventListener('change', renderCalendar)
byId('cal-mode-month').addEventListener('click', () => { calMode = 'month'; renderCalendar() })
byId('cal-mode-week').addEventListener('click', () => { calMode = 'week'; renderCalendar() })

byId('admin-to-portal').addEventListener('click', () => openPortal().catch(reportAdmin))
byId('admin-to-workspace').addEventListener('click', () => openWorkspace(actor).catch(reportAdmin))
byId('admin-nav').addEventListener('click', event => {
  if (event.target.dataset.adminView) showAdminSection(event.target.dataset.adminView).catch(reportAdmin)
})
byId('admin-user-search').addEventListener('input', () => loadAdminUsers().catch(reportAdmin))
byId('admin-user-role').addEventListener('change', () => loadAdminUsers().catch(reportAdmin))
byId('admin-user-status').addEventListener('change', () => loadAdminUsers().catch(reportAdmin))
byId('admin-grant-org-form').addEventListener('submit', async event => {
  event.preventDefault()
  const eventSelectId = byId('grant-event-select').value
  const personId = byId('grant-person-select').value
  const roleLabel = byId('grant-role-label').value
  if (!eventSelectId || !personId) return
  try {
    await api(`admin/events/${eventSelectId}/organizers`, { person_id: personId, role_label: roleLabel })
    byId('admin-notice').textContent = 'Organizer access granted.'
    await loadAdminOrganizers()
  } catch (error) { reportAdmin(error) }
})

byId('vol-app-filter').addEventListener('change', () => {
  if (eventId && canManage()) loadVolunteerOps(eventId).catch(report)
})
byId('detail-back').addEventListener('click', () => openPortal().catch(reportPortal))
byId('browse-more-events').addEventListener('click', () => openPortal().catch(reportPortal))
byId('public-search').addEventListener('input', renderDiscoveryPortal)
byId('public-category').addEventListener('change', renderDiscoveryPortal)
byId('public-date-filter').addEventListener('change', renderDiscoveryPortal)
byId('public-clear-filters').addEventListener('click', () => {
  byId('public-search').value = ''
  byId('public-category').value = ''
  byId('public-date-filter').value = ''
  renderDiscoveryPortal()
})
byId('tab-signin').addEventListener('click', () => setAuthMode('signin'))
byId('tab-signup').addEventListener('click', () => setAuthMode('signup'))

byId('login-form').addEventListener('submit', async event => {
  event.preventDefault()
  const submit = event.currentTarget.querySelector('button')
  const details = Object.fromEntries(new FormData(event.currentTarget))
  byId('login-error').textContent = ''
  submit.disabled = true
  try { await handleAuthenticated(await api('login', details)) }
  catch (error) { byId('login-error').textContent = error.message }
  finally { submit.disabled = false }
})
byId('register-form').addEventListener('submit', async event => {
  event.preventDefault()
  const submit = event.currentTarget.querySelector('button[type="submit"]')
  const details = Object.fromEntries(new FormData(event.currentTarget))
  byId('register-error').textContent = ''
  submit.disabled = true
  try { await handleAuthenticated(await api('register', details)) }
  catch (error) { byId('register-error').textContent = error.message }
  finally { submit.disabled = false }
})
byId('demo-accounts').addEventListener('click', event => {
  const btn = event.target.closest('button[data-account]')
  const id = btn?.dataset.account
  if (!id) return
  const form = byId('login-form')
  form.elements.email.value = id + '@club.test'
  form.elements.password.value = 'clubdesk-demo'
  form.requestSubmit()
})
const doSignOut = async () => {
  try {
    await api('logout', {})
    actor = undefined
    pendingEventId = undefined
    await openPortal()
  } catch (error) { report(error); reportPortal(error) }
}
byId('sign-out').addEventListener('click', doSignOut)
byId('portal-signout').addEventListener('click', doSignOut)
byId('admin-sign-out').addEventListener('click', doSignOut)

byId('views').addEventListener('click', event => {
  if (event.target.dataset.view) showView(event.target.dataset.view)
})
byId('task-search').addEventListener('input', renderTasks)
byId('task-filter').addEventListener('change', renderTasks)
byId('close-editor').addEventListener('click', () => editor.close())
const assistant = byId('assistant')
let assistantBusy = false
byId('ask-ai').addEventListener('click', () => {
  const manager = canManage()
  byId('assistant-context').textContent = snapshot.event.title + (manager ? ' · Event planning & volunteer ops' : ' · My tasks')
  byId('assistant-question').value = manager
    ? 'What should we focus on first to get this event ready?'
    : 'Break down my next task into simple steps.'
  byId('assistant-status').textContent = ''
  byId('assistant-status').className = 'error'
  byId('assistant-answer-box').hidden = true
  byId('assistant-answer').textContent = ''
  byId('assistant-badge').textContent = ''
  assistant.showModal()
})
byId('close-assistant').addEventListener('click', () => {
  if (!assistantBusy) assistant.close()
})
assistant.addEventListener('cancel', event => {
  if (assistantBusy) event.preventDefault()
})
byId('assistant-form').addEventListener('submit', async event => {
  event.preventDefault()
  if (assistantBusy) return
  const message = byId('assistant-question').value.trim()
  const statusEl = byId('assistant-status')
  const submitBtn = byId('assistant-submit')
  const closeBtn = byId('close-assistant')
  if (!message) {
    statusEl.className = 'error'
    statusEl.textContent = 'Enter a question first.'
    return
  }
  assistantBusy = true
  submitBtn.disabled = true
  closeBtn.disabled = true
  submitBtn.textContent = 'Generating...'
  statusEl.className = 'assistant-loading'
  statusEl.textContent = 'Generating advisory suggestion...'
  byId('assistant-answer-box').hidden = true
  try {
    const res = await api('ai/ask', { message, event_id: eventId })
    statusEl.textContent = ''
    byId('assistant-badge').textContent = `${res.notice} (${res.model})`
    byId('assistant-answer').textContent = res.answer
    byId('assistant-answer-box').hidden = false
  } catch (error) {
    statusEl.className = 'error'
    statusEl.textContent = error.message
  } finally {
    assistantBusy = false
    submitBtn.disabled = false
    closeBtn.disabled = false
    submitBtn.textContent = 'Ask assistant'
  }
})
byId('new-event').addEventListener('click', () => setupEditor('New event', eventFields({ status: 'draft' }), 'Create event', values => api('events', values)))
byId('edit-event').addEventListener('click', () => {
  const current = snapshot.event
  const id = current.id
  setupEditor('Edit event', eventFields(current), 'Save changes', values => api('events/' + id, values, 'PATCH'))
})
byId('new-task').addEventListener('click', () => {
  const id = eventId
  setupEditor('Add task', [
    field('Task name', 'title', { max: 120 }), field('Due date', 'due', { type: 'date', value: snapshot.event.day }),
    field('Essential for event day', 'essential', { type: 'checkbox', required: false })
  ], 'Create task', values => api('events/' + id + '/tasks', { ...values, essential: Boolean(values.essential) }))
})
byId('editor-form').addEventListener('submit', async event => {
  event.preventDefault()
  if (!save) return
  const submit = actions.querySelector('[type=submit]')
  byId('editor-error').textContent = ''
  submit.disabled = true
  byId('close-editor').disabled = true
  actions.firstElementChild.disabled = true
  try {
    const data = await save(Object.fromEntries(new FormData(event.currentTarget)))
    if (data && data.event) {
      if (data.event.id === eventId) render(data)
      else await selectEvent(data.event.id, await api('events'), data)
    }
    editor.close()
  } catch (error) { byId('editor-error').textContent = error.message }
  finally {
    submit.disabled = false
    byId('close-editor').disabled = false
    actions.firstElementChild.disabled = false
  }
})
editor.addEventListener('cancel', event => {
  if (byId('close-editor').disabled) event.preventDefault()
})

byId('preview-sign-out').addEventListener('click', doSignOut)
byId('preview-back-btn').addEventListener('click', () => {
  if (actor?.system_role === 'admin') openAdminDashboard().catch(reportAdmin)
  else if (actor?.system_role === 'student') openPortal().catch(reportPortal)
  else openWorkspace(actor, eventId).catch(report)
})
byId('nav-explore-more').addEventListener('click', event => {
  event.stopPropagation()
  const trigger = byId('nav-explore-more')
  const dropdown = byId('explore-dropdown')
  const nextHidden = !dropdown.hidden
  if (!nextHidden) {
    renderExploreNavMenu()
    const rect = trigger.getBoundingClientRect()
    const dropWidth = Math.min(340, window.innerWidth - 24)
    const viewportX = Math.max(12, Math.min(rect.left, window.innerWidth - 12 - dropWidth))
    dropdown.style.width = `${dropWidth}px`
    dropdown.style.left = `${Math.round(viewportX - rect.left)}px`
    dropdown.style.right = 'auto'
  }
  dropdown.hidden = nextHidden
  trigger.setAttribute('aria-expanded', String(!nextHidden))
})
document.addEventListener('click', event => {
  const wrap = byId('explore-menu-wrap')
  if (wrap && !wrap.contains(event.target)) closeExploreMenu()
})

// ---------------------------------------------------------------------------
// CAMPUS TOOLS — INTEGRATED PRODUCT INTERFACES (SAMPLE FRONTEND WORKFLOWS)
// ---------------------------------------------------------------------------

const PREVIEW_CATEGORIES = [
  { id: 'ai', label: 'AI Intelligence' },
  { id: 'ops', label: 'Event Operations' },
  { id: 'student', label: 'Student Experience' },
  { id: 'club', label: 'Club Management' }
]

const PREVIEW_MODULES = [
  {
    id: 'ai-autopilot',
    cat: 'ai',
    title: 'AI Event Autopilot',
    roles: ['organizer', 'admin'],
    desc: 'Generate structured event plans, organizing team splits, milestones, and execution timelines.'
  },
  {
    id: 'ai-matching',
    cat: 'ai',
    title: 'AI Volunteer Matching',
    roles: ['organizer', 'admin'],
    desc: 'Compare volunteer skill fit, availability windows, and role compatibility across campus.'
  },
  {
    id: 'ai-meeting',
    cat: 'ai',
    title: 'Meeting-to-Execution',
    roles: ['organizer', 'admin'],
    desc: 'Convert committee meeting notes into decisions, task owners, and target deadlines.'
  },
  {
    id: 'ai-risk',
    cat: 'ai',
    title: 'Event Risk Predictor',
    roles: ['organizer', 'admin'],
    desc: 'Monitor event readiness, identify scheduling blockers, and review preventive actions.'
  },
  {
    id: 'qr-attendance',
    cat: 'ops',
    title: 'Smart QR Attendance',
    roles: ['student', 'organizer', 'admin'],
    desc: 'Manage digital event passes, gate check-in telemetry, and attendee check-in rosters.'
  },
  {
    id: 'resource-booking',
    cat: 'ops',
    title: 'Campus Resource Booking',
    roles: ['organizer', 'admin'],
    desc: 'Browse seminar halls, conference rooms, and AV equipment availability schedules.'
  },
  {
    id: 'club-collab',
    cat: 'ops',
    title: 'Club Collaboration Network',
    roles: ['student', 'organizer', 'admin'],
    desc: 'Explore campus societies, inter-club initiatives, and joint festival partnerships.'
  },
  {
    id: 'achievement-passport',
    cat: 'student',
    title: 'Digital Achievement Passport',
    roles: ['student', 'admin'],
    desc: 'Verified-format student portfolio highlighting leadership, volunteer hours, and awards.'
  },
  {
    id: 'opportunity-engine',
    cat: 'student',
    title: 'Campus Opportunity Engine',
    roles: ['student', 'admin'],
    desc: 'Discover hackathons, technical workshops, competitions, and student club recruitment.'
  },
  {
    id: 'budget-intel',
    cat: 'club',
    title: 'Budget & Expense Intelligence',
    roles: ['organizer', 'admin'],
    desc: 'Analyze allocated event budgets, department expenditures, and cost efficiency in INR.'
  }
]

const ICON_PATHS = {
  ai: ['M12 2v4', 'M12 18v4', 'M4.93 4.93l2.83 2.83', 'M16.24 16.24l2.83 2.83', 'M2 12h4', 'M18 12h4', 'M4.93 19.07l2.83-2.83', 'M16.24 7.76l2.83-2.83'],
  ops: ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M3 14h7v7H3z', 'M14 14h7v7h-7z'],
  student: ['M12 3l9 4.5-9 4.5-9-4.5z', 'M5 10.5v5c0 2 3.1 3.5 7 3.5s7-1.5 7-3.5v-5'],
  club: ['M4 19h16', 'M6 15V9', 'M10 15V5', 'M14 15v-4', 'M18 15V7'],
  admin: ['M12 2l8 4v6c0 5-3.4 9.4-8 10-4.6-.6-8-5-8-10V6z']
}

function makeIcon(kind) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('icon-inline')
  for (const d of (ICON_PATHS[kind] || ICON_PATHS.ops)) {
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', d)
    svg.appendChild(p)
  }
  return svg
}

function makeSampleQrSvg() {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 120 120')
  svg.setAttribute('width', '140')
  svg.setAttribute('height', '140')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'Digital entry QR ticket graphic')
  const bg = document.createElementNS(ns, 'rect')
  bg.setAttribute('width', '120')
  bg.setAttribute('height', '120')
  bg.setAttribute('fill', '#f6f5f1')
  bg.setAttribute('stroke', '#111214')
  bg.setAttribute('stroke-width', '2')
  svg.appendChild(bg)
  const cells = [
    [10, 10, 28, 28], [82, 10, 28, 28], [10, 82, 28, 28],
    [48, 12, 8, 8], [62, 12, 8, 8], [50, 26, 12, 8],
    [14, 48, 10, 10], [32, 52, 8, 14], [48, 48, 16, 16], [70, 50, 10, 8], [90, 48, 16, 10],
    [48, 72, 12, 10], [66, 70, 14, 12], [88, 70, 18, 18], [52, 94, 14, 12], [74, 92, 10, 14]
  ]
  for (const [x, y, w, h] of cells) {
    const r = document.createElementNS(ns, 'rect')
    r.setAttribute('x', String(x))
    r.setAttribute('y', String(y))
    r.setAttribute('width', String(w))
    r.setAttribute('height', String(h))
    r.setAttribute('fill', x === 48 && y === 48 ? '#1d4ed8' : '#111214')
    svg.appendChild(r)
  }
  return svg
}

function makeReadinessGauge(pct, options = {}) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 120 120')
  svg.setAttribute('width', '118')
  svg.setAttribute('height', '118')
  svg.setAttribute('aria-hidden', 'true')
  const track = document.createElementNS(ns, 'circle')
  track.setAttribute('cx', '60')
  track.setAttribute('cy', '60')
  track.setAttribute('r', '46')
  track.setAttribute('fill', 'none')
  track.setAttribute('stroke', '#eceae4')
  track.setAttribute('stroke-width', '10')
  const circ = 2 * Math.PI * 46
  const arc = document.createElementNS(ns, 'circle')
  arc.setAttribute('cx', '60')
  arc.setAttribute('cy', '60')
  arc.setAttribute('r', '46')
  arc.setAttribute('fill', 'none')
  arc.setAttribute('stroke', options.highRisk ? '#d9480f' : '#1d4ed8')
  arc.setAttribute('stroke-width', '10')
  arc.setAttribute('stroke-linecap', 'butt')
  arc.setAttribute('transform', 'rotate(-90 60 60)')
  const targetDash = (circ * Math.max(0, Math.min(100, pct))) / 100
  if (prefersReducedMotion()) {
    arc.setAttribute('stroke-dasharray', `${targetDash} ${circ}`)
  } else {
    arc.setAttribute('stroke-dasharray', `0 ${circ}`)
    arc.style.transition = 'stroke-dasharray 520ms cubic-bezier(0.22, 1, 0.36, 1)'
    requestAnimationFrame(() => {
      arc.setAttribute('stroke-dasharray', `${targetDash} ${circ}`)
    })
  }
  const txt = document.createElementNS(ns, 'text')
  txt.setAttribute('x', '60')
  txt.setAttribute('y', '66')
  txt.setAttribute('text-anchor', 'middle')
  txt.setAttribute('font-size', '22')
  txt.setAttribute('font-weight', '800')
  txt.setAttribute('fill', '#111214')
  animateCountUp(txt, pct, { suffix: '%', duration: 420 })
  svg.append(track, arc, txt)
  return svg
}

function getPreviewRoleKey() {
  if (!actor) return 'public'
  if (actor.system_role === 'admin') return 'admin'
  if (actor.system_role === 'student') return 'student'
  return 'organizer'
}

function getVisiblePreviewModules() {
  const roleKey = getPreviewRoleKey()
  if (roleKey === 'public') return []
  if (roleKey === 'admin') return PREVIEW_MODULES
  return PREVIEW_MODULES.filter(mod => mod.roles.includes(roleKey))
}

function closeExploreMenu() {
  const dropdown = byId('explore-dropdown')
  const trigger = byId('nav-explore-more')
  if (dropdown) dropdown.hidden = true
  if (trigger) trigger.setAttribute('aria-expanded', 'false')
}

function populatePreviewGroups(container, onSelect, activeId) {
  const modules = getVisiblePreviewModules()
  const fragments = []
  const isDropdown = container.id === 'explore-dropdown'
  const btnCls = isDropdown ? 'explore-item-btn' : 'sidebar-preview-btn'
  if (getPreviewRoleKey() === 'admin') {
    const overviewBtn = button(undefined, () => onSelect('tools-overview'), btnCls)
    if (activeId === 'tools-overview') overviewBtn.setAttribute('aria-current', 'page')
    const left = node('span', undefined, 'explore-item-left')
    left.append(makeIcon('admin'), node('span', 'Campus Tools Overview'))
    overviewBtn.append(left)
    fragments.push(overviewBtn)
  }
  for (const cat of PREVIEW_CATEGORIES) {
    const items = modules.filter(m => m.cat === cat.id)
    if (!items.length) continue
    const group = node('div')
    group.append(node('div', cat.label, isDropdown ? 'explore-group-title' : 'sidebar-cat-label'))
    const list = node('div', undefined, 'explore-group-list')
    for (const mod of items) {
      const btn = button(undefined, () => onSelect(mod.id), btnCls)
      if (activeId === mod.id) btn.setAttribute('aria-current', 'page')
      const left = node('span', undefined, 'explore-item-left')
      left.append(makeIcon(mod.cat), node('span', mod.title))
      btn.append(left)
      list.append(btn)
    }
    group.append(list)
    fragments.push(group)
  }
  container.replaceChildren(...fragments)
}

function renderExploreNavMenu() {
  const wrap = byId('explore-menu-wrap')
  const dropdown = byId('explore-dropdown')
  if (!wrap || !dropdown) return
  const modules = getVisiblePreviewModules()
  wrap.hidden = !modules.length
  if (!modules.length) {
    dropdown.replaceChildren()
    return
  }
  populatePreviewGroups(dropdown, id => {
    closeExploreMenu()
    openPreviewModule(id)
  }, activePreviewId)
}

function renderSidebarUpcoming(selector) {
  const container = document.querySelector(selector)
  if (!container) return
  populatePreviewGroups(container, id => openPreviewModule(id), activePreviewId)
}

let activePreviewId = ''

function setPreviewNotice(msg) {
  byId('preview-notice').textContent = msg
}

function modulePageHeader(title, subtitle, options = {}) {
  const header = node('header', undefined, 'module-header')
  const copy = node('div', undefined, 'module-header-copy')
  copy.append(node('h1', title), node('p', subtitle))
  const meta = node('div', undefined, 'module-header-meta')
  if (options.sample !== false) meta.append(node('span', 'Sample Data', 'pill sample-tag'))
  if (options.rightNode) meta.append(options.rightNode)
  header.append(copy, meta)
  return header
}

function previewCardPanel(title, subtitle, badgeText) {
  const panel = node('section', undefined, 'panel')
  const top = node('div', undefined, 'panel-top')
  const head = node('div')
  head.append(node('h2', title))
  if (subtitle) head.append(node('p', subtitle, 'reg-summary'))
  top.append(head)
  if (badgeText) top.append(node('span', badgeText, 'pill sample-tag'))
  panel.append(top)
  return panel
}

function renderAdminToolsOverview(stage) {
  stage.append(modulePageHeader(
    'Campus Tools Directory',
    'Unified suite of event planning, AI operations, campus resource coordination, and student engagement workflows.',
    { sample: true }
  ))
  const grid = node('div', undefined, 'grid-3')
  for (const mod of PREVIEW_MODULES) {
    const cat = PREVIEW_CATEGORIES.find(c => c.id === mod.cat)
    const card = node('article', undefined, 'metric-card')
    const top = node('div', undefined, 'card-head')
    const isAutopilot = mod.id === 'ai-autopilot'
    const isDemoEngine = ['ai-matching', 'ai-meeting', 'ai-risk', 'budget-intel'].includes(mod.id)
    const badgeLabel = isAutopilot ? 'Live / Demo AI' : (isDemoEngine ? 'Demo Mode AI' : 'Sample Data')
    const badgeClass = isAutopilot ? 'pill submitted' : (isDemoEngine ? 'pill demo-tag' : 'pill sample-tag')
    top.append(
      node('span', cat?.label || mod.cat, 'pill open'),
      node('span', badgeLabel, badgeClass)
    )
    const foot = node('div', undefined, 'card-foot')
    foot.append(
      node('small', 'Access: ' + mod.roles.join(', ')),
      button('Open Tool', () => openPreviewModule(mod.id), 'quiet')
    )
    card.append(top, node('h3', mod.title), node('p', mod.desc, 'reg-summary'), foot)
    grid.append(card)
  }
  stage.append(grid)
}

// A. AI Event Autopilot — Live Gemini Two-Pane Planning Workspace
const AUTOPILOT_EVENT_TYPES = [
  '24-Hour Hackathon',
  'Hands-on Technical Workshop',
  'Technical Symposium',
  'Seminar / Guest Lecture',
  'Inter-College Coding Competition',
  'Entrepreneurship & Pitch Event',
  'Cultural Club Showcase',
  'Campus Sports Tournament'
]

function autopilotBadgePanel(title, subtitle, badgeText, badgeCls = 'pill open') {
  const panel = node('section', undefined, 'panel')
  const top = node('div', undefined, 'panel-top')
  const head = node('div')
  head.append(node('h2', title))
  if (subtitle) head.append(node('p', subtitle, 'reg-summary'))
  top.append(head)
  if (badgeText) top.append(node('span', badgeText, badgeCls))
  panel.append(top)
  return panel
}

function renderAutopilotModule(stage) {
  stage.append(modulePageHeader(
    'AI Event Autopilot',
    'Generate an end-to-end event blueprint across timeline, tasks, volunteers, equipment, budget, and risks. Uses live Gemini when configured, or Demo Mode offline.',
    { sample: false, rightNode: node('span', 'Live Gemini / Demo Mode', 'pill submitted') }
  ))

  const workspace = node('div', undefined, 'autopilot-workspace')
  const configPanel = autopilotBadgePanel(
    'Event Configuration',
    'Enter event details to draft an execution plan',
    'Organizer / Admin',
    'pill open'
  )

  const formBody = node('form', undefined, 'panel-body')
  formBody.noValidate = true

  const nameInput = node('input')
  nameInput.type = 'text'
  nameInput.name = 'event_name'
  nameInput.maxLength = 120
  nameInput.required = true
  nameInput.placeholder = 'e.g. AcroTech Hackathon 2027'

  const typeInput = node('input')
  typeInput.type = 'text'
  typeInput.name = 'event_type'
  typeInput.maxLength = 80
  typeInput.required = true
  typeInput.placeholder = 'e.g. 24-Hour Hackathon'
  typeInput.setAttribute('list', 'autopilot-type-options')

  const typeDatalist = node('datalist')
  typeDatalist.id = 'autopilot-type-options'
  for (const opt of AUTOPILOT_EVENT_TYPES) {
    const o = node('option')
    o.value = opt
    typeDatalist.append(o)
  }

  const dateInput = node('input')
  dateInput.type = 'date'
  dateInput.name = 'event_date'
  dateInput.required = true

  const attendeesInput = node('input')
  attendeesInput.type = 'number'
  attendeesInput.name = 'expected_attendees'
  attendeesInput.min = '1'
  attendeesInput.max = '50000'
  attendeesInput.step = '1'
  attendeesInput.required = true
  attendeesInput.placeholder = 'e.g. 250'

  const venueInput = node('input')
  venueInput.type = 'text'
  venueInput.name = 'venue'
  venueInput.maxLength = 120
  venueInput.required = true
  venueInput.placeholder = 'e.g. Main Auditorium & CS Labs'

  const budgetInput = node('input')
  budgetInput.type = 'text'
  budgetInput.name = 'available_budget'
  budgetInput.maxLength = 60
  budgetInput.required = true
  budgetInput.placeholder = 'e.g. INR 45,000'

  const objArea = node('textarea')
  objArea.name = 'event_objectives'
  objArea.rows = 4
  objArea.minLength = 10
  objArea.maxLength = 1200
  objArea.required = true
  objArea.placeholder = 'Describe target outcomes, participant experience, tracks, and institutional goals...'

  const formError = node('p', '', 'error')
  formError.setAttribute('role', 'alert')

  const wrapField = (lbl, el, extra) => {
    const label = node('label', lbl)
    label.append(el)
    if (extra) label.append(extra)
    return label
  }

  const rowDateCap = node('div', undefined, 'two-col')
  rowDateCap.append(
    wrapField('Event Date', dateInput),
    wrapField('Expected Attendees', attendeesInput)
  )

  const rowVenueBudget = node('div', undefined, 'two-col')
  rowVenueBudget.append(
    wrapField('Venue', venueInput),
    wrapField('Available Budget', budgetInput)
  )

  const submitBtn = node('button', 'Generate Event Plan', 'primary')
  submitBtn.type = 'submit'

  const fillExampleBtn = button('Fill Example Brief', () => {
    const future = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10)
    nameInput.value = 'AcroTech AI & Civic Hackathon'
    typeInput.value = '24-Hour Hackathon'
    dateInput.value = future
    attendeesInput.value = '250'
    venueInput.value = 'Main Auditorium & Block-B Seminar Labs'
    budgetInput.value = 'INR 50,000'
    objArea.value = 'Host an inter-department 24-hour engineering hackathon focused on campus sustainability and student developer tools with faculty mentorship and live project demos.'
    formError.textContent = ''
  }, 'quiet')

  const formActions = node('div', undefined, 'autopilot-form-actions')
  formActions.append(submitBtn, fillExampleBtn)

  const makeFormGroup = (eyebrow, ...children) => {
    const group = node('div', undefined, 'autopilot-form-group')
    group.append(node('div', eyebrow, 'autopilot-group-title'), ...children)
    return group
  }

  formBody.append(
    makeFormGroup(
      '01 · Event Identity',
      wrapField('Event Name', nameInput),
      wrapField('Event Type', typeInput, typeDatalist)
    ),
    makeFormGroup(
      '02 · Schedule, Scale & Budget',
      rowDateCap,
      rowVenueBudget
    ),
    makeFormGroup(
      '03 · Event Objectives',
      wrapField('Event Objectives', objArea)
    ),
    formError,
    formActions
  )
  configPanel.append(formBody)

  const outputWrap = node('div', undefined, 'stack swiss-stagger')
  let isBusy = false
  let lastPayload = null
  let variationCount = 0

  const setBusy = busy => {
    isBusy = busy
    submitBtn.disabled = busy
    fillExampleBtn.disabled = busy
    submitBtn.textContent = busy ? 'Generating Event Plan...' : 'Generate Event Plan'
    for (const btn of outputWrap.querySelectorAll('[data-autopilot-action]')) {
      btn.disabled = busy
    }
  }

  const renderEmptyState = () => {
    outputWrap.replaceChildren()
    const panel = autopilotBadgePanel(
      'Event Blueprint Workspace',
      'Provide event details and click Generate Event Plan',
      'Live or Demo Mode',
      'pill open'
    )
    const body = node('div', undefined, 'panel-body')
    body.append(
      node('p', 'Generates a structured 8-section plan covering overview and objectives, preparation timeline, task breakdown with deadlines, volunteer requirements, equipment checklist, estimated budget allocation, potential risks, and preventive recommendations.'),
      node('p', 'When GEMINI_API_KEY is configured on the server, live Gemini AI runs. Otherwise, Club Desk automatically uses the offline Demo Mode engine.', 'reg-summary')
    )
    panel.append(body)
    outputWrap.append(panel)
  }

  const startLoadingSequence = eventName => {
    outputWrap.replaceChildren()
    const panel = autopilotBadgePanel(
      'Generating Event Plan',
      `Drafting execution blueprint for "${eventName}"`,
      'In Progress',
      'pill submitted'
    )
    const body = node('div', undefined, 'panel-body autopilot-loading')
    body.setAttribute('role', 'status')

    const progressTrack = node('div', undefined, 'autopilot-progress-track')
    const progressFill = node('div', undefined, 'autopilot-progress-fill')
    progressTrack.append(progressFill)

    const stageLabels = [
      'Analysing Event',
      'Building Timeline',
      'Allocating Resources',
      'Evaluating Risks'
    ]
    const stepList = node('ol', undefined, 'autopilot-steps')
    const stepNodes = stageLabels.map(lbl => {
      const li = node('li', undefined, 'autopilot-step')
      li.append(node('span', undefined, 'autopilot-step-dot'), node('span', lbl))
      stepList.append(li)
      return li
    })

    const statusLine = node('strong', 'Analysing event parameters...')
    body.append(
      statusLine,
      progressTrack,
      stepList,
      node('p', 'Preparing timeline milestones, suggested task deadlines, volunteer allocations, equipment checklist, budget breakdown, and risk mitigations.', 'reg-summary')
    )
    panel.append(body)
    outputWrap.append(panel)

    const pcts = [22, 48, 76, 94]
    const messages = [
      'Analysing event scope, attendance & venue...',
      'Building preparation timeline & deadlines...',
      'Allocating volunteers, equipment & budget...',
      'Evaluating operational risks & mitigations...'
    ]
    let stepIdx = 0
    const applyStep = idx => {
      stepNodes.forEach((el, i) => {
        el.classList.toggle('is-done', i < idx)
        el.classList.toggle('is-active', i === idx)
      })
      progressFill.style.width = `${pcts[idx]}%`
      statusLine.textContent = messages[idx]
    }
    applyStep(0)

    if (prefersReducedMotion()) {
      applyStep(3)
      return {
        waitMinChoreography: () => Promise.resolve(),
        stop: () => {}
      }
    }

    const timer = setInterval(() => {
      if (stepIdx < 3) {
        stepIdx += 1
        applyStep(stepIdx)
      }
    }, 220)

    const minDelay = new Promise(resolve => setTimeout(resolve, 820))
    return {
      waitMinChoreography: () => minDelay.then(() => {
        stepNodes.forEach(el => { el.classList.remove('is-active'); el.classList.add('is-done') })
        progressFill.style.width = '100%'
      }),
      stop: () => clearInterval(timer)
    }
  }

  const renderErrorState = (message, payloadForFallback) => {
    outputWrap.replaceChildren()
    const panel = autopilotBadgePanel(
      'AI Event Plan Request Issue',
      'Server request could not complete',
      'Error',
      'pill blocked'
    )
    panel.classList.add('autopilot-error-panel')
    const body = node('div', undefined, 'panel-body')
    const errText = node('p', message, 'error')
    errText.setAttribute('role', 'alert')
    body.append(
      errText,
      node('p', 'Retry the server request or run the local Offline Demo Engine directly in your browser.', 'reg-summary')
    )
    const actionRow = node('div', undefined, 'autopilot-form-actions')
    if (lastPayload) {
      const retryBtn = button('Retry Request', () => {
        executeGeneration(lastPayload, variationCount)
      }, 'primary')
      retryBtn.dataset.autopilotAction = 'retry'
      actionRow.append(retryBtn)
    }
    if (payloadForFallback) {
      const offlineBtn = button('Run Offline Demo Mode', () => {
        const plan = generateLocalEventPlan(payloadForFallback, { variation: variationCount })
        renderPlanResult({
          mode: 'demo',
          simulated: true,
          advisory: true,
          notice: 'Demo Mode (Simulated AI) — Generated locally in browser because the server endpoint was unreachable. Advisory only; not saved to database.',
          fallback_reason: message,
          model: 'Demo Mode · Browser Offline Engine',
          generated_at: new Date().toISOString(),
          input: payloadForFallback,
          plan
        })
        setPreviewNotice(`Demo Mode (Simulated AI): Local event plan generated for "${payloadForFallback.event_name}".`)
      }, 'quiet')
      offlineBtn.dataset.autopilotAction = 'offline-demo'
      actionRow.append(offlineBtn)
    }
    if (actionRow.children.length) body.append(actionRow)
    panel.append(body)
    outputWrap.append(panel)
  }

  const levelPillClass = level => {
    if (level === 'High') return 'blocked'
    if (level === 'Low') return 'open'
    return 'submitted'
  }

  const renderPlanResult = data => {
    outputWrap.replaceChildren()
    const { input, plan, notice, model, generated_at: generatedAt, mode, simulated, fallback_reason: fallbackReason } = data
    const isDemo = mode === 'demo' || Boolean(simulated)
    const generatedTime = generatedAt ? new Date(generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''

    const banner = node('section', undefined, 'panel autopilot-advisory-banner')
    const bannerTop = node('div', undefined, 'panel-top')
    const bannerCopy = node('div', undefined, 'autopilot-banner-copy')
    const pillRow = node('div', undefined, 'detail-pills')
    pillRow.append(
      node('span', isDemo ? 'Demo Mode · Simulated AI' : 'Live Gemini AI · Advisory Only', isDemo ? 'pill demo-tag' : 'pill submitted'),
      node('span', 'Not Saved to Database', 'pill open'),
      node('span', isDemo ? `Engine: ${model}` : `Model: ${model}`, 'pill soon-tag')
    )
    if (generatedTime) pillRow.append(node('span', `Generated ${generatedTime}`, 'pill soon-tag'))
    bannerCopy.append(
      pillRow,
      node('h2', `Event Plan: ${input.event_name}`),
      node('p', notice, 'reg-summary')
    )
    if (isDemo && fallbackReason) {
      bannerCopy.append(node('small', `Live mode inactive: ${fallbackReason}`, 'reg-summary'))
    }
    const regenBtn = button('Regenerate Plan', () => {
      const payload = validateFormInputs()
      if (payload) {
        variationCount += 1
        executeGeneration(payload, variationCount)
      }
    }, 'btn-dark')
    regenBtn.dataset.autopilotAction = 'regenerate'
    bannerTop.append(bannerCopy, regenBtn)
    banner.append(bannerTop)

    // 1. Event Overview & Objectives
    const overviewPanel = autopilotBadgePanel(
      '1. Event Overview & Objectives',
      `${input.event_type} · ${displayDay(input.event_date)} · ${input.venue}`,
      'AI Draft',
      'pill submitted'
    )
    const overviewBody = node('div', undefined, 'panel-body')
    const kpiGrid = node('div', undefined, 'grid-3')
    for (const [val, lbl, countTarget, countSuffix] of [
      [displayDay(input.event_date), 'Target Date', null, ''],
      [`${input.expected_attendees}`, 'Expected Attendees', input.expected_attendees, ''],
      [input.available_budget, 'Available Budget', null, ''],
      [input.venue, 'Venue', null, ''],
      [`${plan.volunteer_requirements.total_recommended} Volunteers`, 'Recommended Crew', plan.volunteer_requirements.total_recommended, ' Volunteers'],
      [`${plan.task_breakdown.length} Tasks`, 'Suggested Deliverables', plan.task_breakdown.length, ' Tasks']
    ]) {
      const kpi = node('div', undefined, 'kpi-card')
      const strongEl = node('strong', val)
      if (countTarget !== null) animateCountUp(strongEl, countTarget, { suffix: countSuffix })
      kpi.append(strongEl, node('span', lbl))
      kpiGrid.append(kpi)
    }
    const objList = node('ul', undefined, 'checklist-notes')
    const objectives = plan.overview.refined_objectives.length
      ? plan.overview.refined_objectives
      : [input.event_objectives]
    for (const obj of objectives) objList.append(node('li', obj))
    overviewBody.append(
      kpiGrid,
      node('p', plan.overview.summary),
      node('h3', 'Core Event Objectives'),
      objList
    )
    overviewPanel.append(overviewBody)

    // 2. Complete Preparation Timeline
    const timelinePanel = autopilotBadgePanel(
      '2. Complete Preparation Timeline',
      'Phased readiness milestones leading up to event day',
      `${plan.preparation_timeline.length} Phases`,
      'pill open'
    )
    const tl = node('ul', undefined, 'timeline')
    for (const item of plan.preparation_timeline) {
      const li = node('li')
      const detailWrap = node('div', undefined, 'autopilot-tl-detail')
      detailWrap.append(node('strong', item.milestone || 'Milestone'))
      if (item.details) detailWrap.append(node('p', item.details, 'reg-summary'))
      li.append(node('span', item.phase, 'timeline-time'), detailWrap)
      tl.append(li)
    }
    timelinePanel.append(tl)

    // 3. Task Breakdown with Suggested Deadlines
    const taskPanel = autopilotBadgePanel(
      '3. Task Breakdown & Suggested Deadlines',
      'Advisory deliverables — create confirmed tasks in Organizer Workspace',
      `${plan.task_breakdown.length} Suggested Tasks`,
      'pill open'
    )
    const taskWrap = node('div', undefined, 'table-wrap')
    const taskTable = node('table', undefined, 'data-table')
    const tHead = node('thead')
    const tHeadRow = node('tr')
    for (const col of ['Task Deliverable', 'Suggested Team', 'Suggested Deadline', 'Priority']) {
      tHeadRow.append(node('th', col))
    }
    tHead.append(tHeadRow)
    const tBody = node('tbody')
    for (const row of plan.task_breakdown) {
      const tr = node('tr')
      const priCell = node('td')
      priCell.append(node('span', row.priority, 'pill ' + levelPillClass(row.priority)))
      tr.append(
        node('td', row.task),
        node('td', row.team),
        node('td', row.suggested_deadline),
        priCell
      )
      tBody.append(tr)
    }
    taskTable.append(tHead, tBody)
    taskWrap.append(taskTable)
    taskPanel.append(taskWrap)

    // 4. Volunteer Requirements & Suggested Responsibilities
    const volPanel = autopilotBadgePanel(
      '4. Volunteer Requirements & Responsibilities',
      'Suggested shift roles and staffing distribution',
      `${plan.volunteer_requirements.total_recommended} Total Recommended`,
      'pill submitted'
    )
    const volBody = node('div', undefined, 'panel-body')
    const volGrid = node('div', undefined, 'grid-2')
    for (const role of plan.volunteer_requirements.roles) {
      const card = node('article', undefined, 'metric-card')
      const head = node('div', undefined, 'card-head')
      head.append(
        node('h3', role.role),
        node('span', `${role.headcount} Volunteers`, 'pill open')
      )
      card.append(head, node('p', role.responsibilities || 'Coordinate assigned event-day desk operations.', 'reg-summary'))
      volGrid.append(card)
    }
    volBody.append(volGrid)
    volPanel.append(volBody)

    // 5. Required Equipment & Resource Checklist
    const equipPanel = autopilotBadgePanel(
      '5. Required Equipment & Resource Checklist',
      'Venue infrastructure, AV gear, signage, and logistics items',
      `${plan.equipment_checklist.length} Items`,
      'pill open'
    )
    const equipWrap = node('div', undefined, 'table-wrap')
    const equipTable = node('table', undefined, 'data-table')
    const eHead = node('thead')
    const eHeadRow = node('tr')
    for (const col of ['Equipment / Resource', 'Quantity', 'Category', 'Notes']) {
      eHeadRow.append(node('th', col))
    }
    eHead.append(eHeadRow)
    const eBody = node('tbody')
    for (const item of plan.equipment_checklist) {
      const tr = node('tr')
      tr.append(
        node('td', item.item),
        node('td', item.quantity),
        node('td', item.category),
        node('td', item.notes || '—')
      )
      eBody.append(tr)
    }
    equipTable.append(eHead, eBody)
    equipWrap.append(equipTable)
    equipPanel.append(equipWrap)

    // 6. Estimated Budget Allocation
    const budgetPanel = autopilotBadgePanel(
      '6. Estimated Budget Allocation',
      `Advisory breakdown aligned with ${input.available_budget}`,
      `${plan.budget_allocation.length} Categories`,
      'pill open'
    )
    const budgetBody = node('div', undefined, 'panel-body')
    for (const item of plan.budget_allocation) {
      const row = node('div', undefined, 'dual-bar-row')
      const head = node('div', undefined, 'bar-head')
      head.append(
        node('span', item.category),
        node('span', `${item.estimated_amount} (${item.share_percent}%)`)
      )
      const track = node('div', undefined, 'bar-track-sm')
      const fill = node('div', undefined, 'bar-fill-allocated')
      fill.style.width = `${Math.max(4, Math.min(100, item.share_percent))}%`
      track.append(fill)
      row.append(head, track)
      if (item.rationale) row.append(node('small', item.rationale, 'reg-summary'))
      budgetBody.append(row)
    }
    budgetPanel.append(budgetBody)

    // 7. Potential Event Risks & 8. Preventive Recommendations
    const riskRecSplit = node('div', undefined, 'grid-2')

    const riskPanel = autopilotBadgePanel(
      '7. Potential Event Risks',
      'Operational, technical, and crowd bottlenecks to watch',
      `${plan.potential_risks.length} Risks`,
      'pill blocked'
    )
    const riskBody = node('div', undefined, 'panel-body')
    for (const risk of plan.potential_risks) {
      const sevKey = risk.severity.toLowerCase()
      const card = node('article', undefined, `risk-card sev-${sevKey}`)
      const head = node('div', undefined, 'card-head')
      head.append(
        node('strong', risk.risk),
        node('span', risk.severity, 'pill ' + levelPillClass(risk.severity))
      )
      card.append(head, node('p', risk.impact || 'May disrupt schedule or attendee experience.', 'reg-summary'))
      riskBody.append(card)
    }
    riskPanel.append(riskBody)

    const recPanel = autopilotBadgePanel(
      '8. Preventive Recommendations',
      'Proactive controls and contingency actions',
      `${plan.preventive_recommendations.length} Actions`,
      'pill submitted'
    )
    const recList = node('div')
    for (const rec of plan.preventive_recommendations) {
      const row = node('div', undefined, 'task-row')
      const body = node('div', undefined, 'task-row-body')
      body.append(
        node('strong', rec.recommendation),
        node('small', `Timing: ${rec.timing}`)
      )
      row.append(body, node('span', rec.target_risk_or_area, 'pill open'))
      recList.append(row)
    }
    recPanel.append(recList)

    riskRecSplit.append(riskPanel, recPanel)

    outputWrap.append(
      banner,
      overviewPanel,
      timelinePanel,
      taskPanel,
      volPanel,
      equipPanel,
      budgetPanel,
      riskRecSplit
    )
  }

  const validateFormInputs = () => {
    formError.textContent = ''
    const event_name = nameInput.value.trim()
    const event_type = typeInput.value.trim()
    const event_date = dateInput.value.trim()
    const attendeesRaw = attendeesInput.value.trim()
    const expected_attendees = Number(attendeesRaw)
    const venue = venueInput.value.trim()
    const available_budget = budgetInput.value.trim()
    const event_objectives = objArea.value.trim()

    const fail = (msg, el) => {
      formError.textContent = msg
      el?.focus()
      return null
    }

    if (event_name.length < 2 || event_name.length > 120) {
      return fail('Enter an event name (2–120 characters).', nameInput)
    }
    if (event_type.length < 2 || event_type.length > 80) {
      return fail('Enter an event type (2–80 characters).', typeInput)
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(event_date)) {
      return fail('Select a valid event date.', dateInput)
    }
    if (!attendeesRaw || !Number.isInteger(expected_attendees) || expected_attendees < 1 || expected_attendees > 50000) {
      return fail('Expected attendees must be a whole number between 1 and 50,000.', attendeesInput)
    }
    if (venue.length < 2 || venue.length > 120) {
      return fail('Enter the event venue (2–120 characters).', venueInput)
    }
    if (!available_budget || available_budget.length > 60 || /^\s*-\s*\d/.test(available_budget) || !/[a-z0-9]/i.test(available_budget)) {
      return fail('Enter a valid available budget (e.g. INR 45,000 or 0 for free event).', budgetInput)
    }
    if (event_objectives.length < 10 || event_objectives.length > 1200) {
      return fail('Describe event objectives in at least 10 characters (max 1200).', objArea)
    }

    return {
      event_name,
      event_type,
      event_date,
      expected_attendees,
      venue,
      available_budget,
      event_objectives
    }
  }

  const executeGeneration = async (payload, variation = 0) => {
    if (isBusy) return
    lastPayload = payload
    setBusy(true)
    setPreviewNotice('')
    const loader = startLoadingSequence(payload.event_name)
    try {
      const [result] = await Promise.all([
        api('ai/event-autopilot', { ...payload, variation }),
        loader.waitMinChoreography()
      ])
      if (!stage.isConnected) return
      renderPlanResult(result)
      const isDemo = result.mode === 'demo' || Boolean(result.simulated)
      setPreviewNotice(
        isDemo
          ? `Demo Mode (Simulated AI): Local event plan generated for "${result.input.event_name}" (not saved to database).`
          : `Live Gemini AI draft generated for "${result.input.event_name}" (advisory only — not saved to database).`
      )
    } catch (error) {
      if (!stage.isConnected) return
      const message = error?.message || 'Failed to generate event plan.'
      formError.textContent = message
      setPreviewNotice(message)
      const allowOfflineFallback = !error?.status || error.status >= 500
      renderErrorState(message, allowOfflineFallback ? payload : null)
    } finally {
      loader.stop()
      if (stage.isConnected) setBusy(false)
    }
  }

  formBody.addEventListener('submit', event => {
    event.preventDefault()
    const payload = validateFormInputs()
    if (!payload) return
    variationCount = 0
    executeGeneration(payload, 0)
  })

  renderEmptyState()
  workspace.append(configPanel, outputWrap)
  stage.append(workspace)
}

// B. AI Volunteer Matching — Offline Rule-Based Scoring & Ranking
function renderVolunteerMatchingModule(stage) {
  stage.append(modulePageHeader(
    'AI Volunteer Matching',
    'Score and rank sample student volunteers by required skills, event focus, and shift availability.',
    { sample: false, rightNode: node('span', 'Demo Mode · Simulated AI', 'pill demo-tag') }
  ))

  const reqSkills = new Set(['Technical', 'Operations'])
  let eventTypeVal = 'Hackathon'
  let availVal = 'any'
  let focusVal = 'Coding & AI'
  let searchQ = ''
  const selectedIds = new Set()

  const configPanel = autopilotBadgePanel(
    'Event Staffing Requirements',
    'Adjust skills, track focus, and availability window to recompute candidate match scores',
    'Demo Mode · Local Scoring',
    'pill demo-tag'
  )
  const configBody = node('div', undefined, 'panel-body')
  const controlsGrid = node('div', undefined, 'grid-3')

  const typeSel = node('select')
  for (const t of ['Hackathon', 'Technical Workshop', 'Seminar / Keynote', 'Cultural Showcase', 'Sports Tournament']) {
    const o = node('option', t)
    o.value = t
    typeSel.append(o)
  }
  typeSel.value = eventTypeVal

  const availSel = node('select')
  for (const [val, lbl] of [
    ['any', 'Any Shift Window'],
    ['full_event', 'Full Event / Weekend'],
    ['weekdays', 'Weekdays + Afternoon'],
    ['morning', 'Morning / Half-Day']
  ]) {
    const o = node('option', lbl)
    o.value = val
    availSel.append(o)
  }
  availSel.value = availVal

  const focusSel = node('select')
  for (const f of [
    'Coding & AI',
    'Event Logistics',
    'Branding & Media',
    'Guest Relations',
    'Hardware & Robotics',
    'Sports & Outdoor',
    'Seminars & Summits',
    'Entrepreneurship'
  ]) {
    const o = node('option', f)
    o.value = f
    focusSel.append(o)
  }
  focusSel.value = focusVal

  const wrapLbl = (txt, el) => {
    const l = node('label', txt)
    l.append(el)
    return l
  }
  controlsGrid.append(
    wrapLbl('Target Event Type', typeSel),
    wrapLbl('Required Availability', availSel),
    wrapLbl('Focus Interest / Track', focusSel)
  )

  const skillLabel = node('div', 'Required Skills (select one or more):', 'reg-summary')
  const skillChipBar = node('div', undefined, 'toolbar-flush')
  const SKILL_OPTIONS = ['Technical', 'Operations', 'Design', 'Marketing', 'Hospitality', 'Management', 'AV & Stage', 'Logistics', 'First Aid']

  const searchRow = node('div', undefined, 'toolbar-flush')
  const searchInput = node('input')
  searchInput.type = 'search'
  searchInput.placeholder = 'Filter ranked candidates by name, skill, or role...'
  const resetBtn = button('Reset Criteria', () => {
    reqSkills.clear()
    reqSkills.add('Technical')
    reqSkills.add('Operations')
    eventTypeVal = 'Hackathon'
    availVal = 'any'
    focusVal = 'Coding & AI'
    searchQ = ''
    typeSel.value = eventTypeVal
    availSel.value = availVal
    focusSel.value = focusVal
    searchInput.value = ''
    renderAll()
  }, 'quiet')
  searchRow.append(searchInput, resetBtn)

  configBody.append(controlsGrid, skillLabel, skillChipBar, searchRow)
  configPanel.append(configBody)

  const kpiStrip = node('div', undefined, 'metrics')
  const grid = node('div', undefined, 'grid-3 swiss-stagger')

  const renderAll = () => {
    for (const btn of skillChipBar.children) {
      btn.setAttribute('aria-pressed', String(reqSkills.has(btn.textContent)))
    }

    const ranked = matchVolunteers({
      event_type: eventTypeVal,
      required_skills: [...reqSkills],
      availability: availVal,
      focus_interest: focusVal
    }, DEMO_VOLUNTEER_PROFILES)

    const q = searchQ.trim().toLowerCase()
    const visible = ranked.filter(c =>
      !q
      || c.name.toLowerCase().includes(q)
      || c.preferredRole.toLowerCase().includes(q)
      || c.dept.toLowerCase().includes(q)
      || c.skills.some(s => s.toLowerCase().includes(q))
    )

    const topCandidate = ranked[0]
    const strongCount = ranked.filter(c => c.score >= 75).length
    kpiStrip.replaceChildren()
    for (const [lbl, val, sub, countVal, suffix] of [
      ['Candidates Screened', String(ranked.length), 'Sample student profiles', ranked.length, ''],
      ['Top Ranked Fit', topCandidate ? `${topCandidate.score}%` : '—', topCandidate ? `${topCandidate.name} · ${topCandidate.preferredRole}` : 'No matches', topCandidate ? topCandidate.score : null, '%'],
      ['Strong Fits (≥75%)', String(strongCount), `For ${eventTypeVal}`, strongCount, ''],
      ['Shortlisted Locally', String(selectedIds.size), 'Demo session only', selectedIds.size, '']
    ]) {
      const k = node('article', undefined, 'metric')
      const strongEl = node('strong', val)
      if (countVal !== null) animateCountUp(strongEl, countVal, { suffix })
      k.append(node('h2', lbl), strongEl, node('span', sub))
      kpiStrip.append(k)
    }

    grid.replaceChildren()
    restartAnimation(grid, 'swiss-stagger')
    if (!visible.length) {
      grid.append(node('p', 'No sample profiles match your search query.', 'empty panel'))
      return
    }

    visible.forEach((c, idx) => {
      const isTop = idx === 0 && !q
      const cardCls = 'metric-card cand-card' + (isTop ? ' is-top-match' : '') + (selectedIds.has(c.id) ? ' is-selected' : '')
      const card = node('article', undefined, cardCls)
      const head = node('div', undefined, 'cand-top')
      head.append(node('span', c.initials, 'cand-avatar'))
      const nameCol = node('div')
      nameCol.append(node('h3', `#${idx + 1} · ${c.name}`), node('small', `${c.dept} · ${c.availLabel}`))
      head.append(nameCol)
      if (isTop) head.append(node('span', 'Top Match', 'pill submitted'))

      const meter = node('div', undefined, 'match-meter')
      const meterHead = node('div', undefined, 'bar-head')
      meterHead.append(node('span', `Suggested Role: ${c.preferredRole}`), node('span', `${c.score}% Match`))
      const track = node('div', undefined, 'match-track')
      const fill = node('div', undefined, 'match-fill')
      fill.style.width = `${c.score}%`
      track.append(fill)
      meter.append(meterHead, track)

      const breakdownGrid = node('div', undefined, 'match-breakdown')
      for (const [bLbl, bVal, bMax] of [
        ['Skills', c.breakdown.skills, 50],
        ['Interest', c.breakdown.interests, 25],
        ['Avail', c.breakdown.availability, 25]
      ]) {
        const stat = node('div', undefined, 'match-stat')
        stat.append(node('span', bLbl), node('strong', `${bVal} / ${bMax}`))
        breakdownGrid.append(stat)
      }
      const explainLine = node('p', c.explanation, 'reg-summary')

      const pills = node('div', undefined, 'detail-pills')
      for (const s of c.skills) {
        const isMatched = c.matchedSkills.includes(s)
        pills.append(node('span', s, 'pill ' + (isMatched ? 'submitted' : 'open')))
      }

      const foot = node('div', undefined, 'card-foot')
      foot.append(
        button(selectedIds.has(c.id) ? 'Shortlisted ✓' : 'Shortlist (Demo)', () => {
          if (selectedIds.has(c.id)) selectedIds.delete(c.id)
          else selectedIds.add(c.id)
          setPreviewNotice('Demo shortlist updated in browser only. Official volunteer approvals happen in Workspace → Volunteers & Shifts.')
          renderAll()
        }, 'quiet'),
        button('Match Details', () => {
          setupEditor(`${c.name} — Demo Match Breakdown`, [
            node('p', `Demo Mode Match: ${c.score}% · Suggested Role: ${c.preferredRole}`, 'pill demo-tag'),
            node('p', `Department & Availability: ${c.dept} · ${c.availLabel}`),
            node('p', `Score Breakdown: Skills ${c.breakdown.skills}/50, Interest ${c.breakdown.interests}/25, Availability ${c.breakdown.availability}/25`),
            node('p', `Why matched: ${c.explanation}`),
            node('p', `Prior Experience: ${c.exp}`),
            node('p', 'Simulated AI scoring on sample student profiles. Manage official volunteers in Event Workspace.', 'reg-summary')
          ])
        }, 'quiet')
      )
      card.append(head, meter, breakdownGrid, explainLine, pills, foot)
      grid.append(card)
    })
  }

  for (const sk of SKILL_OPTIONS) {
    skillChipBar.append(button(sk, () => {
      if (reqSkills.has(sk)) reqSkills.delete(sk)
      else reqSkills.add(sk)
      renderAll()
    }, 'quiet'))
  }
  typeSel.addEventListener('change', () => { eventTypeVal = typeSel.value; renderAll() })
  availSel.addEventListener('change', () => { availVal = availSel.value; renderAll() })
  focusSel.addEventListener('change', () => { focusVal = focusSel.value; renderAll() })
  searchInput.addEventListener('input', () => { searchQ = searchInput.value; renderAll() })

  renderAll()
  stage.append(kpiStrip, configPanel, grid)
}

// C. Meeting-to-Execution — Local Rule-Based Notes Parser & Editable Action Board
const MEETING_PRESETS = {
  hackathon: {
    title: 'AcroTech Hackathon Planning Sync',
    notes: [
      'Confirmed 6-track hackathon layout for AcroTech Hackathon 2027.',
      'Aditi will verify 300-seat Main Auditorium reservation and projector throw alignment by Friday 17:00.',
      'Riya Sharma should circulate volunteer call for morning gate check-in and hospitality desks by Saturday 12:00.',
      'Technical Team needs to confirm backup Wi-Fi router allocation with IT support by Monday 15:00.',
      'Rohan can finalize sponsor standee dimensions and print spec by Tuesday.',
      'Nobody volunteered to own the overnight power strip safety check.'
    ].join('\n')
  },
  winterBuild: {
    title: 'Winter Build Day Committee Notes',
    notes: [
      'We agreed to 60 seats for Winter Build Day.',
      'Aditi says Seminar Hall B is tentatively held. The facilities office still needs to send the booking confirmation.',
      'Rohan can design the poster by Dec 21, but do not publish it until the room is confirmed.',
      'Meera sent the registration form to Ananya for review.',
      'Nobody volunteered to own the accessibility check.'
    ].join('\n')
  }
}

function renderMeetingModule(stage) {
  stage.append(modulePageHeader(
    'Meeting-to-Execution',
    'Paste committee meeting notes or load a local .txt/.md file to extract decisions, blockers, owners, and editable action items.',
    { sample: false, rightNode: node('span', 'Demo Mode · Simulated AI', 'pill demo-tag') }
  ))

  const briefGrid = node('div', undefined, 'grid-2')
  const notesPanel = autopilotBadgePanel(
    'Committee Notes Input',
    'Local rule-based extraction — zero network requests',
    'Demo Mode',
    'pill demo-tag'
  )
  const notesBody = node('div', undefined, 'panel-body')

  const presetBar = node('div', undefined, 'toolbar-flush')
  const notesArea = node('textarea')
  notesArea.rows = 6
  notesArea.placeholder = 'Paste meeting notes or action bullets (e.g., "Aditi will confirm Main Auditorium by Friday 17:00...")'
  notesArea.value = MEETING_PRESETS.hackathon.notes

  const notesMetaBar = node('div', undefined, 'notes-meta-bar')
  const notesCountSpan = node('span')
  const updateNotesMeta = () => {
    const raw = notesArea.value
    const lines = raw.trim() ? raw.trim().split(/\r?\n/).length : 0
    const words = raw.trim() ? raw.trim().split(/\s+/).length : 0
    notesCountSpan.textContent = `${lines} line${lines === 1 ? '' : 's'} · ${words} word${words === 1 ? '' : 's'}`
  }
  updateNotesMeta()
  notesArea.addEventListener('input', updateNotesMeta)
  notesMetaBar.append(notesCountSpan, node('span', 'Rule-based offline parser · Ready'))

  const refDateRow = node('div', undefined, 'two-col')
  const refDateInput = node('input')
  refDateInput.type = 'date'
  refDateInput.value = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  const fileInput = node('input')
  fileInput.type = 'file'
  fileInput.accept = '.txt,.md,text/plain,text/markdown'

  const lblRef = node('label', 'Reference Event Date (for relative deadlines)')
  lblRef.append(refDateInput)
  const lblFile = node('label', 'Load Local .txt / .md Notes (Offline)')
  lblFile.append(fileInput)
  refDateRow.append(lblRef, lblFile)

  let extracted = parseMeetingNotes(notesArea.value, refDateInput.value)
  let editableActions = extracted.actions.map(a => ({ ...a }))

  const summaryPanel = autopilotBadgePanel(
    'Captured Decisions & Open Blockers',
    'Extracted locally from committee text',
    'Rule-Based Digest',
    'pill open'
  )
  const decBody = node('div', undefined, 'panel-body')

  const boardPanel = autopilotBadgePanel(
    'Extracted Action Items Board',
    'Edit task text, owners, deadlines, or priorities inline (browser-only demo)',
    'Editable Results',
    'pill submitted'
  )
  const addRowBtn = button('+ Add Action Item', () => {
    editableActions.push({
      id: `act-${Date.now()}`,
      item: 'New follow-up task',
      owner: 'Organizing Team',
      dept: 'General',
      deadline: 'Before Next Sync',
      priority: 'Medium',
      done: false
    })
    drawRows()
  }, 'quiet')
  boardPanel.querySelector('.panel-top').append(addRowBtn)

  const meetingStatsBar = node('div', undefined, 'meeting-metrics-bar')
  boardPanel.append(meetingStatsBar)

  const tblWrap = node('div', undefined, 'table-wrap')
  const table = node('table', undefined, 'data-table')
  const thead = node('thead')
  const hr = node('tr')
  for (const col of ['Done', 'Action Item', 'Owner', 'Suggested Deadline', 'Priority', 'State', 'Remove']) {
    hr.append(node('th', col))
  }
  thead.append(hr)
  const tbody = node('tbody')

  const drawDigest = () => {
    decBody.replaceChildren()
    restartAnimation(decBody)
    decBody.append(node('p', extracted.summary, 'reg-summary'))

    const decHead = node('h3', `Key Decisions (${extracted.decisions.length})`)
    decBody.append(decHead)
    if (extracted.decisions.length) {
      for (let i = 0; i < extracted.decisions.length; i++) {
        const dc = node('div', undefined, 'decision-card')
        dc.append(node('strong', `0${i + 1} · Confirmed Decision`), node('p', extracted.decisions[i], 'reg-summary'))
        decBody.append(dc)
      }
    } else {
      decBody.append(node('p', 'No explicit finalized decisions detected. Include words like "agreed", "confirmed", or "approved".', 'reg-summary'))
    }

    const blkHead = node('h3', `Open Blockers & Gaps (${extracted.blockers.length})`)
    decBody.append(blkHead)
    if (extracted.blockers.length) {
      for (const blk of extracted.blockers) {
        const bc = node('div', undefined, 'risk-card sev-high')
        const blkTop = node('div', undefined, 'card-head')
        blkTop.append(node('strong', 'Open Blocker'), node('span', 'Needs Attention', 'pill blocked'))
        bc.append(blkTop, node('p', blk, 'reg-summary'))
        decBody.append(bc)
      }
    } else {
      decBody.append(node('p', 'No unresolved blockers flagged in these notes.', 'reg-summary'))
    }
  }

  const updateMeetingStats = () => {
    const total = editableActions.length
    const highCount = editableActions.filter(a => a.priority === 'High').length
    const unassigned = editableActions.filter(a => /unassigned/i.test(a.owner)).length
    const completed = editableActions.filter(a => a.done).length
    meetingStatsBar.replaceChildren()
    for (const [lbl, val] of [
      ['Extracted Tasks', total],
      ['High Priority', highCount],
      ['Unassigned', unassigned],
      ['Completed', completed]
    ]) {
      const chip = node('div', undefined, 'meeting-stat-chip')
      chip.append(node('span', lbl), node('strong', String(val)))
      meetingStatsBar.append(chip)
    }
  }

  const drawRows = () => {
    updateMeetingStats()
    tbody.replaceChildren()
    if (!editableActions.length) {
      const tr = node('tr')
      const td = node('td', 'No action items extracted yet. Paste notes above and click Extract Action Items.')
      td.colSpan = 7
      tr.append(td)
      tbody.append(tr)
      return
    }
    for (const act of editableActions) {
      const tr = node('tr')
      const chkTd = node('td')
      const chk = node('input')
      chk.type = 'checkbox'
      chk.checked = act.done
      chk.setAttribute('aria-label', 'Mark action complete')
      chk.addEventListener('change', () => {
        act.done = chk.checked
        drawRows()
      })
      chkTd.append(chk)

      const itemTd = node('td')
      const itemInput = node('input')
      itemInput.type = 'text'
      itemInput.value = act.item
      itemInput.setAttribute('aria-label', 'Action item description')
      itemInput.addEventListener('input', () => { act.item = itemInput.value })
      itemTd.append(itemInput, node('small', `Inferred track: ${act.dept}`))

      const ownerTd = node('td')
      const ownerInput = node('input')
      ownerInput.type = 'text'
      ownerInput.value = act.owner
      ownerInput.setAttribute('aria-label', 'Action owner')
      ownerInput.addEventListener('input', () => {
        act.owner = ownerInput.value
        updateMeetingStats()
      })
      ownerTd.append(ownerInput)

      const deadTd = node('td')
      const deadInput = node('input')
      deadInput.type = 'text'
      deadInput.value = act.deadline
      deadInput.setAttribute('aria-label', 'Suggested deadline')
      deadInput.addEventListener('input', () => { act.deadline = deadInput.value })
      deadTd.append(deadInput)

      const priTd = node('td')
      const priSel = node('select')
      priSel.setAttribute('aria-label', 'Action priority')
      for (const p of ['High', 'Medium', 'Low']) {
        const o = node('option', p)
        o.value = p
        priSel.append(o)
      }
      priSel.value = act.priority
      priSel.addEventListener('change', () => {
        act.priority = priSel.value
        updateMeetingStats()
      })
      priTd.append(priSel)

      const stTd = node('td')
      stTd.append(node('span', act.done ? 'Completed' : 'Pending', 'pill ' + (act.done ? 'approved' : 'open')))

      const rmTd = node('td')
      rmTd.append(button('Remove', () => {
        editableActions = editableActions.filter(x => x.id !== act.id)
        drawRows()
      }, 'quiet'))

      tr.append(chkTd, itemTd, ownerTd, deadTd, priTd, stTd, rmTd)
      tbody.append(tr)
    }
  }

  const runExtraction = () => {
    const text = notesArea.value.trim()
    if (!text) {
      setPreviewNotice('Enter or load meeting notes before extracting action items.')
      return
    }
    updateNotesMeta()
    const apply = () => {
      extracted = parseMeetingNotes(text, refDateInput.value)
      editableActions = extracted.actions.map(a => ({ ...a }))
      drawDigest()
      drawRows()
      setPreviewNotice(`Demo Mode (Simulated AI): ${extracted.summary}`)
    }
    if (prefersReducedMotion()) {
      apply()
    } else {
      setPreviewNotice('Demo Mode: Parsing decisions, blockers, owners & deadlines...')
      setTimeout(apply, 180)
    }
  }

  presetBar.append(
    button('Extract Action Items', runExtraction, 'primary'),
    button('Load Hackathon Notes', () => {
      notesArea.value = MEETING_PRESETS.hackathon.notes
      runExtraction()
    }, 'quiet'),
    button('Load Winter Build Day', () => {
      notesArea.value = MEETING_PRESETS.winterBuild.notes
      runExtraction()
    }, 'quiet'),
    button('Clear', () => {
      notesArea.value = ''
      extracted = { decisions: [], blockers: [], actions: [], summary: 'Cleared. Paste notes to extract action items.' }
      editableActions = []
      drawDigest()
      drawRows()
    }, 'quiet')
  )

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      notesArea.value = String(reader.result || '')
      runExtraction()
    }
    reader.readAsText(file)
  })

  notesBody.append(notesArea, notesMetaBar, refDateRow, presetBar)
  notesPanel.append(notesBody)
  summaryPanel.append(decBody)
  briefGrid.append(notesPanel, summaryPanel)

  drawDigest()
  drawRows()
  table.append(thead, tbody)
  tblWrap.append(table)
  boardPanel.append(tblWrap)
  stage.append(briefGrid, boardPanel)
}

// D. Event Risk Predictor — Deterministic Rule-Based Risk Analyzer
function renderRiskModule(stage) {
  stage.append(modulePageHeader(
    'AI Event Risk Predictor',
    'Analyze attendance, venue capacity, budget, resources, and volunteer coverage using deterministic rules.',
    { sample: false, rightNode: node('span', 'Demo Mode · Simulated AI', 'pill demo-tag') }
  ))

  const formPanel = autopilotBadgePanel(
    'Event Risk Parameters',
    'Adjust metrics or load a scenario to analyze operational risks offline',
    'Deterministic Rule Engine',
    'pill demo-tag'
  )
  const formBody = node('form', undefined, 'panel-body')

  const typeSel = node('select')
  for (const t of ['Hackathon', 'Workshop', 'Seminar', 'Cultural Showcase', 'Sports Tournament']) {
    const o = node('option', t)
    o.value = t
    typeSel.append(o)
  }
  const venueTypeSel = node('select')
  for (const vt of ['Auditorium', 'Computer Labs', 'Seminar Hall', 'Open Ground']) {
    const o = node('option', vt)
    o.value = vt
    venueTypeSel.append(o)
  }
  const resStatusSel = node('select')
  for (const rs of ['Confirmed', 'Tentative', 'Not Booked']) {
    const o = node('option', rs)
    o.value = rs
    resStatusSel.append(o)
  }

  const numField = (val, min = 0) => {
    const i = node('input')
    i.type = 'number'
    i.min = String(min)
    i.value = String(val)
    return i
  }

  const attendeesIn = numField(240, 1)
  const capacityIn = numField(220, 1)
  const daysIn = numField(6, 0)
  const availBudgetIn = numField(35000, 0)
  const reqBudgetIn = numField(50000, 0)
  const confVolIn = numField(11, 0)
  const targetVolIn = numField(22, 1)

  const wrapLbl = (txt, el) => {
    const l = node('label', txt)
    l.append(el)
    return l
  }

  const gridInputs = node('div', undefined, 'grid-3')
  gridInputs.append(
    wrapLbl('Event Type', typeSel),
    wrapLbl('Venue Type', venueTypeSel),
    wrapLbl('Venue & AV Status', resStatusSel),
    wrapLbl('Expected Attendees', attendeesIn),
    wrapLbl('Venue Capacity', capacityIn),
    wrapLbl('Days Until Event', daysIn),
    wrapLbl('Available Budget (INR)', availBudgetIn),
    wrapLbl('Required Budget (INR)', reqBudgetIn),
    wrapLbl('Confirmed Volunteers', confVolIn),
    wrapLbl('Target Volunteers', targetVolIn)
  )

  const applyScenario = cfg => {
    typeSel.value = cfg.event_type
    venueTypeSel.value = cfg.venue_type
    resStatusSel.value = cfg.resource_status
    attendeesIn.value = String(cfg.expected_attendees)
    capacityIn.value = String(cfg.venue_capacity)
    daysIn.value = String(cfg.days_until_event)
    availBudgetIn.value = String(cfg.available_budget)
    reqBudgetIn.value = String(cfg.required_budget)
    confVolIn.value = String(cfg.confirmed_volunteers)
    targetVolIn.value = String(cfg.target_volunteers)
    runAnalysis()
  }

  const presetRow = node('div', undefined, 'autopilot-form-actions')
  const analyzeBtn = node('button', 'Analyze Event Risks', 'primary')
  analyzeBtn.type = 'submit'
  presetRow.append(
    analyzeBtn,
    button('Overbooked Hackathon', () => applyScenario({
      event_type: 'Hackathon', venue_type: 'Computer Labs', resource_status: 'Tentative',
      expected_attendees: 280, venue_capacity: 220, days_until_event: 4,
      available_budget: 32000, required_budget: 50000, confirmed_volunteers: 9, target_volunteers: 24
    }), 'quiet'),
    button('Well-Prepared Workshop', () => applyScenario({
      event_type: 'Workshop', venue_type: 'Seminar Hall', resource_status: 'Confirmed',
      expected_attendees: 85, venue_capacity: 120, days_until_event: 18,
      available_budget: 22000, required_budget: 18000, confirmed_volunteers: 8, target_volunteers: 8
    }), 'quiet'),
    button('Understaffed Outdoor Fest', () => applyScenario({
      event_type: 'Cultural Showcase', venue_type: 'Open Ground', resource_status: 'Not Booked',
      expected_attendees: 420, venue_capacity: 500, days_until_event: 8,
      available_budget: 65000, required_budget: 75000, confirmed_volunteers: 10, target_volunteers: 30
    }), 'quiet')
  )

  formBody.append(gridInputs, presetRow)
  formPanel.append(formBody)

  const telemetry = node('div', undefined, 'risk-telemetry')
  let sevFilter = 'All'
  const riskPanel = autopilotBadgePanel('Risk Monitoring Matrix', 'Filter detected operational risks by severity', 'Demo Mode', 'pill demo-tag')
  const bar = node('div', undefined, 'toolbar')
  const listWrap = node('div', undefined, 'panel-body swiss-stagger')
  let currentAnalysis = null

  const SEV_ORDER = { High: 0, Medium: 1, Low: 2 }

  const drawRisks = () => {
    listWrap.replaceChildren()
    restartAnimation(listWrap, 'swiss-stagger')
    if (!currentAnalysis) return
    const items = currentAnalysis.risks
      .filter(r => sevFilter === 'All' || r.severity === sevFilter)
      .sort((a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9))
    if (!items.length) {
      listWrap.append(node('p', `No ${sevFilter.toLowerCase()} severity risks detected for these parameters.`, 'empty'))
    }
    for (const r of items) {
      const sevCls = r.severity === 'High' ? 'sev-high' : (r.severity === 'Medium' ? 'sev-medium' : 'sev-low')
      const badgeCls = r.severity === 'High' ? 'blocked' : (r.severity === 'Medium' ? 'submitted' : 'open')
      const card = node('article', undefined, `risk-card ${sevCls}`)
      const top = node('div', undefined, 'card-head')
      const pills = node('div', undefined, 'detail-pills')
      pills.append(node('span', r.category, 'pill open'), node('span', `${r.severity} Risk`, 'pill ' + badgeCls))
      top.append(node('h3', r.title), pills)
      const mitBox = node('div', undefined, 'risk-mitigation-box')
      mitBox.append(node('strong', 'Recommended Mitigation: '), document.createTextNode(r.mitigation))
      const riskFoot = node('div', undefined, 'card-foot')
      riskFoot.append(button('Inspect Mitigation Plan', () => {
        setupEditor(`Mitigation Plan — ${r.title}`, [
          node('p', `${r.severity} Severity · Category: ${r.category}`, 'pill ' + badgeCls),
          node('p', `Rule Explanation: ${r.explanation}`),
          node('p', `Mitigation Suggestion: ${r.mitigation}`),
          node('p', 'Generated offline by the deterministic Risk Predictor rule engine.', 'reg-summary')
        ])
      }, 'quiet'))
      card.append(
        top,
        node('p', r.explanation),
        mitBox,
        riskFoot
      )
      listWrap.append(card)
    }
    for (const b of bar.children) b.setAttribute('aria-pressed', String(b.textContent === sevFilter))
  }

  const runAnalysis = () => {
    currentAnalysis = predictEventRisks({
      event_type: typeSel.value,
      venue_type: venueTypeSel.value,
      resource_status: resStatusSel.value,
      expected_attendees: Number(attendeesIn.value) || 1,
      venue_capacity: Number(capacityIn.value) || 1,
      days_until_event: Math.max(0, Number(daysIn.value) || 0),
      available_budget: Math.max(0, Number(availBudgetIn.value) || 0),
      required_budget: Math.max(0, Number(reqBudgetIn.value) || 0),
      confirmed_volunteers: Math.max(0, Number(confVolIn.value) || 0),
      target_volunteers: Math.max(1, Number(targetVolIn.value) || 1)
    })

    telemetry.replaceChildren()
    const isHighRisk = currentAnalysis.overallLevel === 'High Risk'
    const gauge = node('div', undefined, 'gauge-box' + (isHighRisk ? ' is-high-risk' : ''))
    gauge.append(
      makeReadinessGauge(currentAnalysis.readinessScore, { highRisk: isHighRisk }),
      node('strong', `Readiness: ${currentAnalysis.overallLevel}`),
      node('small', `Risk index ${currentAnalysis.riskIndex}/100 · Demo Mode`)
    )

    const kpiWrap = node('div', undefined, 'grid-2')
    const m = currentAnalysis.metrics
    for (const [title, val, pct, noteText] of [
      ['Volunteer Coverage', `${confVolIn.value} / ${targetVolIn.value}`, m.staffingPct, `${m.staffingPct}% of target crew confirmed`],
      ['Venue Capacity Load', `${attendeesIn.value} / ${capacityIn.value}`, m.capacityPct, `${venueTypeSel.value} seat utilization`],
      ['Budget Coverage', `${m.budgetPct}%`, m.budgetPct, `₹${Number(availBudgetIn.value || 0).toLocaleString('en-IN')} vs ₹${Number(reqBudgetIn.value || 0).toLocaleString('en-IN')}`],
      ['Detected Blockers', `${m.highCount} High · ${m.medCount} Med`, Math.min(100, m.highCount * 35 + m.medCount * 15), `${currentAnalysis.risks.length} total risk rule matches`]
    ]) {
      const card = node('div', undefined, 'kpi-card')
      const sBar = node('div', undefined, 'seat-bar')
      const fill = node('span')
      fill.style.width = `${Math.max(4, Math.min(100, pct))}%`
      sBar.append(fill)
      card.append(node('span', title), node('strong', val), sBar, node('small', noteText))
      kpiWrap.append(card)
    }
    telemetry.append(gauge, kpiWrap)
    drawRisks()
  }

  for (const s of ['All', 'High', 'Medium', 'Low']) {
    bar.append(button(s, () => { sevFilter = s; drawRisks() }, 'quiet'))
  }
  riskPanel.append(bar, listWrap)

  formBody.addEventListener('submit', e => {
    e.preventDefault()
    runAnalysis()
    setPreviewNotice(`Demo Mode (Simulated AI): Risk telemetry updated (${currentAnalysis.overallLevel}, Readiness ${currentAnalysis.readinessScore}%).`)
  })

  runAnalysis()
  stage.append(formPanel, telemetry, riskPanel)
}

// E. Smart QR Attendance — Event Check-In Dashboard
const SAMPLE_QR_EVENTS = {
  'AI Innovation Summit': { gate: 'Main Auditorium · Gate A', checked: 168, pending: 42, pct: '80%', code: 'AITR-AIS-2027-042' },
  'AcroTech Hackathon 2027': { gate: 'Innovation Block · Hall 1', checked: 244, pending: 56, pct: '81%', code: 'AITR-ATH-2027-118' },
  'Web Development Bootcamp': { gate: 'CSE Lab Wing · Lab 3', checked: 84, pending: 16, pct: '84%', code: 'AITR-WDB-2027-029' }
}

const SAMPLE_CHECKINS = [
  { name: 'Rohan Kulkarni', dept: 'CSE · 3rd Year', pass: 'AITR-AIS-104', status: 'Checked In', time: '09:12 AM' },
  { name: 'Priya Nair', dept: 'IT · 2nd Year', pass: 'AITR-AIS-108', status: 'Checked In', time: '09:19 AM' },
  { name: 'Kabir Joshi', dept: 'ECE · 3rd Year', pass: 'AITR-AIS-115', status: 'Pending', time: '—' },
  { name: 'Sneha Tiwari', dept: 'CSE · 2nd Year', pass: 'AITR-AIS-122', status: 'Checked In', time: '09:28 AM' },
  { name: 'Devansh Mehta', dept: 'CSBS · 1st Year', pass: 'AITR-AIS-129', status: 'Pending', time: '—' }
]

function renderQrAttendanceModule(stage) {
  const isStudentView = getPreviewRoleKey() === 'student'
  let selectedEventName = 'AI Innovation Summit'

  const selWrap = node('div', undefined, 'toolbar-flush')
  const evSelect = node('select')
  evSelect.setAttribute('aria-label', 'Select event for check-in view')
  for (const evName of Object.keys(SAMPLE_QR_EVENTS)) {
    const o = node('option', evName)
    o.value = evName
    evSelect.append(o)
  }
  selWrap.append(evSelect)
  stage.append(modulePageHeader(
    'Smart QR Attendance',
    'Digital entry credentials, gate check-in telemetry, and event-day attendance logs.',
    { rightNode: selWrap }
  ))

  const dynamicWrap = node('div', undefined, 'stack')
  const drawQrView = () => {
    const ev = SAMPLE_QR_EVENTS[selectedEventName]
    dynamicWrap.replaceChildren()
    const layout = node('div', undefined, 'qr-layout')

    const ticket = node('article', undefined, 'qr-ticket')
    const th = node('div', undefined, 'qr-ticket-head')
    th.append(node('strong', selectedEventName), node('small', ev.gate))
    const tb = node('div', undefined, 'qr-ticket-body')
    tb.append(
      makeSampleQrSvg(),
      node('strong', isStudentView ? (actor?.name || 'Registered Student') : 'Aarav Jain (Sample Pass)'),
      node('small', `Pass Code: ${ev.code}`),
      node('span', 'Verified Entry Pass · Sample', 'pill submitted')
    )
    ticket.append(th, tb)

    const rightCol = node('div', undefined, 'stack')
    const scanner = node('div', undefined, 'qr-viewfinder')
    const reticle = node('div', 'Align Pass QR Code', 'qr-reticle')
    const scanControls = node('div', undefined, 'toolbar-flush')
    const passInput = node('input')
    passInput.placeholder = 'Enter pass code (e.g. AITR-AIS-104)'
    passInput.style.width = 'min(230px, 100%)'
    scanControls.append(
      passInput,
      button('Scan QR', () => {
        setPreviewNotice('QR scanning requires camera hardware integration, which is not active in this sample environment.')
      }, 'primary')
    )
    scanner.append(
      node('strong', isStudentView ? 'Gate Check-In Pass Verification' : 'Event Gate Scanner Console'),
      reticle,
      node('small', 'Present digital ticket at venue check-in counter.'),
      scanControls
    )

    const kpis = node('div', undefined, 'grid-3')
    for (const [val, lbl] of [[String(ev.checked), 'Checked In'], [String(ev.pending), 'Pending Entry'], [ev.pct, 'Attendance Rate']]) {
      const k = node('div', undefined, 'kpi-card')
      k.append(node('strong', val), node('span', lbl))
      kpis.append(k)
    }
    rightCol.append(scanner, kpis)
    layout.append(ticket, rightCol)
    dynamicWrap.append(layout)

    if (!isStudentView) {
      const rosterPanel = previewCardPanel(`Attendance Roster — ${selectedEventName}`, 'Live-format gate log', 'Sample Data')
      const searchRow = node('div', undefined, 'toolbar')
      const qInput = node('input')
      qInput.type = 'search'
      qInput.placeholder = 'Filter attendees by name, department, or pass ID...'
      searchRow.append(qInput)
      const tblWrap = node('div', undefined, 'table-wrap')
      const table = node('table', undefined, 'data-table')
      const thead = node('thead')
      const hr = node('tr')
      for (const h of ['Student', 'Department', 'Pass ID', 'Check-in Status', 'Timestamp']) hr.append(node('th', h))
      thead.append(hr)
      const tbody = node('tbody')

      const drawRoster = () => {
        const q = qInput.value.trim().toLowerCase()
        const rows = SAMPLE_CHECKINS.filter(r => !q || r.name.toLowerCase().includes(q) || r.dept.toLowerCase().includes(q) || r.pass.toLowerCase().includes(q))
        tbody.replaceChildren()
        for (const r of rows) {
          const tr = node('tr')
          const stCell = node('td')
          stCell.append(node('span', r.status, 'pill ' + (r.status === 'Checked In' ? 'submitted' : 'open')))
          tr.append(node('td', r.name), node('td', r.dept), node('td', r.pass), stCell, node('td', r.time))
          tbody.append(tr)
        }
      }
      qInput.addEventListener('input', drawRoster)
      drawRoster()
      table.append(thead, tbody)
      tblWrap.append(table)
      rosterPanel.append(searchRow, tblWrap)
      dynamicWrap.append(rosterPanel)
    }
  }

  evSelect.addEventListener('change', () => { selectedEventName = evSelect.value; drawQrView() })
  drawQrView()
  stage.append(dynamicWrap)
}

// F. Campus Resource Booking — Reservation Catalogue & Weekly Schedule
const SAMPLE_RESOURCES = [
  { name: 'Main Seminar Hall', cat: 'Hall', cap: '220 Seats · Dual Laser Projector', state: 'Available', img: '/assets/event-conference.jpg', slot: '10:00 – 17:00 Open' },
  { name: 'Conference Room A', cat: 'Room', cap: '36 Seats · Smart Board & Audio', state: 'Reserved', img: '/assets/campus-orientation.jpg', slot: '11:00 – 13:00 Reserved' },
  { name: 'Auditorium', cat: 'Hall', cap: '650 Seats · Full Stage Lighting', state: 'Available', img: '/assets/campus-hero.jpg', slot: 'Full Day Open' },
  { name: 'Projector Set 01', cat: 'AV Gear', cap: '4K Portable Unit + 120" Screen', state: 'Reserved', img: '/assets/event-workshop.jpg', slot: 'Checked Out Until 16:00' },
  { name: 'DSLR Camera Kit', cat: 'Media', cap: '24–70mm Lens + Tripod + Mic', state: 'Available', img: '/assets/campus-activity.jpg', slot: 'Ready for Pickup' },
  { name: 'Sound System', cat: 'AV Gear', cap: '2x Line-Array Speakers + Mixer', state: 'Unavailable', img: '/assets/campus-societies.jpg', slot: 'Scheduled Maintenance' }
]

function renderResourceBookingModule(stage) {
  stage.append(modulePageHeader(
    'Campus Resource Booking',
    'Inspect hall capacities, check AV and media gear availability, and review weekly booking slots.'
  ))

  let statusFilter = 'All'
  let catFilter = 'All Types'
  const filterPanel = previewCardPanel('Resource Catalogue', 'Venues and equipment inventory across campus blocks', 'Sample Data')
  const toolbar = node('div', undefined, 'toolbar')
  const catSel = node('select')
  for (const t of ['All Types', 'Hall', 'Room', 'AV Gear', 'Media']) {
    const o = node('option', t)
    o.value = t
    catSel.append(o)
  }
  const btnBar = node('div', undefined, 'toolbar-flush')
  const grid = node('div', undefined, 'grid-3')

  const drawResources = () => {
    grid.replaceChildren()
    const items = SAMPLE_RESOURCES.filter(r =>
      (statusFilter === 'All' || r.state === statusFilter) &&
      (catFilter === 'All Types' || r.cat === catFilter)
    )
    if (!items.length) {
      grid.append(node('p', 'No campus resources match the selected status and type.', 'empty panel'))
      return
    }
    for (const r of items) {
      const card = node('article', undefined, 'event-card')
      const cover = node('div', undefined, 'card-cover')
      cover.append(eventImage(r.img, r.name), node('span', r.state, 'card-date-flag'))
      const body = node('div', undefined, 'card-body')
      const pillCls = r.state === 'Available' ? 'submitted' : (r.state === 'Reserved' ? 'open' : 'blocked')
      const pills = node('div', undefined, 'detail-pills')
      pills.append(node('span', r.cat, 'pill open'), node('span', r.state, 'pill ' + pillCls))
      const foot = node('div', undefined, 'card-foot')
      foot.append(
        node('small', r.slot),
        button('Explore Resource', () => {
          setPreviewNotice(`Viewing booking summary for ${r.name} (sample inventory only — no reservation submitted).`)
          setupEditor(`${r.name} — Resource Reservation Summary`, [
            node('p', `${r.cat} · ${r.state} (Sample Data)`, 'pill ' + pillCls),
            node('p', `Specifications: ${r.cap}`),
            node('p', `Current Slot Window: ${r.slot}`),
            node('p', 'Submission workflow note: Live booking approvals connect to campus administration in production.', 'reg-summary')
          ])
        }, 'quiet')
      )
      body.append(pills, node('h3', r.name), node('p', r.cap, 'reg-summary'), foot)
      card.append(cover, body)
      grid.append(card)
    }
    for (const b of btnBar.children) b.setAttribute('aria-pressed', String(b.textContent === statusFilter))
  }

  for (const st of ['All', 'Available', 'Reserved', 'Unavailable']) {
    btnBar.append(button(st, () => { statusFilter = st; drawResources() }, 'quiet'))
  }
  catSel.addEventListener('change', () => { catFilter = catSel.value; drawResources() })
  toolbar.append(catSel, btnBar)
  filterPanel.append(toolbar)
  drawResources()

  const calPanel = previewCardPanel('Weekly Resource Schedule', 'Block allocation snapshot across Monday–Friday', 'Sample Data')
  const tblWrap = node('div', undefined, 'table-wrap')
  const tbl = node('table', undefined, 'data-table')
  const thead = node('thead')
  const hr = node('tr')
  for (const col of ['Resource', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) hr.append(node('th', col))
  thead.append(hr)
  const tbody = node('tbody')
  for (const row of [
    ['Main Seminar Hall', 'Available', 'Reserved · Workshop', 'Available', 'Reserved · Seminar', 'Available'],
    ['Conference Room A', 'Reserved · Club Sync', 'Available', 'Available', 'Reserved', 'Available'],
    ['Auditorium', 'Available', 'Available', 'Reserved · Orientation', 'Available', 'Available'],
    ['DSLR Camera Kit', 'Available', 'Reserved', 'Available', 'Available', 'Reserved'],
    ['Sound System', 'Maintenance', 'Maintenance', 'Available', 'Available', 'Reserved']
  ]) {
    const tr = node('tr')
    tr.append(node('td', row[0]))
    for (let i = 1; i < row.length; i++) {
      const val = row[i]
      const cls = val.startsWith('Available') ? 'slot-avail' : (val.startsWith('Maintenance') ? 'slot-unavail' : 'slot-res')
      tr.append(node('td', val, cls))
    }
    tbody.append(tr)
  }
  tbl.append(thead, tbody)
  tblWrap.append(tbl)
  calPanel.append(tblWrap)
  stage.append(filterPanel, grid, calPanel)
}

// G. Club Collaboration Network — Networking & Partnership Dashboard
const SAMPLE_CLUBS = [
  { code: 'RC', name: 'Robotics Club', cat: 'Hardware & IoT', lead: '42 Active Members', project: 'Autonomous Rover Kit', desc: 'Autonomous rovers, embedded sensors, and line-follower fabrication.' },
  { code: 'CC', name: 'Coding Club', cat: 'Software & AI', lead: '110 Active Members', project: 'AITR Open-Source Sprint', desc: 'Competitive programming, open-source sprints, and peer code reviews.' },
  { code: 'IC', name: 'Innovation Club', cat: 'Product & Design', lead: '58 Active Members', project: 'Campus Patent Clinic', desc: 'Design thinking studios, patent clinics, and prototype showcases.' },
  { code: 'CU', name: 'Cultural Club', cat: 'Arts & Stage', lead: '85 Active Members', project: 'Annual Cultural Showcase', desc: 'Music ensembles, theatre showcases, and campus fest stage direction.' },
  { code: 'EC', name: 'Entrepreneurship Cell', cat: 'Startups & Pitch', lead: '64 Active Members', project: 'Seed Pitch Cohort', desc: 'Founder fireside chats, B-plan clinics, and investor demo days.' },
  { code: 'PC', name: 'Photography Club', cat: 'Media & Press', lead: '35 Active Members', project: 'Campus Chronicle Archive', desc: 'Event coverage, editorial visual storytelling, and post-production.' }
]

function renderClubCollabModule(stage) {
  stage.append(modulePageHeader(
    'Club Collaboration Network',
    'Connect student societies, coordinate joint multi-club festivals, and browse active campus projects.'
  ))

  const spotlight = node('section', undefined, 'collab-spotlight')
  const topTags = node('div', undefined, 'detail-pills')
  topTags.append(node('span', 'Featured Inter-Club Initiative', 'pill submitted'), node('span', 'Sample Data', 'pill open'))
  const meta = node('div', undefined, 'detail-pills')
  for (const clubTag of ['Robotics Club', 'Coding Club', 'Innovation Club', 'Photography Club']) meta.append(node('span', clubTag, 'pill open'))
  const spotActions = node('div', undefined, 'toolbar-flush')
  spotActions.append(
    button('Explore Collaboration', () => {
      setPreviewNotice('Collaboration details opened locally. Inter-club partnership requests are not dispatched to the backend.')
    }, 'primary'),
    button('Preview Joint Event', () => {
      setupEditor('AI & Robotics Innovation Week — Proposal', [
        node('p', '5-Day Co-Hosted Festival · 4 Participating Clubs', 'pill submitted'),
        node('p', 'Schedule Overview: Days 1–2 Hardware Lab, Day 3 AI Model Sprint, Days 4–5 Campus Exhibition & Press Coverage.'),
        node('p', 'Sample inter-club proposal only.', 'reg-summary')
      ])
    }, 'quiet')
  )
  spotlight.append(
    topTags,
    node('h2', 'AI & Robotics Innovation Week'),
    node('p', 'Joint five-day interdisciplinary showcase bringing hardware fabrication, software prototyping, design sprints, and media documentation together across AITR.'),
    meta,
    spotActions
  )

  const dirPanel = previewCardPanel('Campus Societies Directory', 'Search clubs or filter by focus domain', 'Sample Data')
  const filterRow = node('div', undefined, 'toolbar')
  const qInput = node('input')
  qInput.type = 'search'
  qInput.placeholder = 'Search club name, project, or category...'
  const catSel = node('select')
  for (const c of ['All Domains', 'Hardware & IoT', 'Software & AI', 'Product & Design', 'Arts & Stage', 'Startups & Pitch', 'Media & Press']) {
    const o = node('option', c)
    o.value = c
    catSel.append(o)
  }
  filterRow.append(qInput, catSel)
  dirPanel.append(filterRow)

  const grid = node('div', undefined, 'grid-3')
  const drawClubs = () => {
    const q = qInput.value.trim().toLowerCase()
    const c = catSel.value
    const list = SAMPLE_CLUBS.filter(club =>
      (c === 'All Domains' || club.cat === c) &&
      (!q || club.name.toLowerCase().includes(q) || club.desc.toLowerCase().includes(q) || club.project.toLowerCase().includes(q))
    )
    grid.replaceChildren()
    if (!list.length) {
      grid.append(node('p', 'No campus clubs match your filter.', 'empty panel'))
      return
    }
    for (const club of list) {
      const card = node('article', undefined, 'metric-card')
      const head = node('div', undefined, 'cand-top')
      head.append(node('span', club.code, 'cand-avatar'))
      const titleCol = node('div')
      titleCol.append(node('h3', club.name), node('small', `${club.cat} · ${club.lead}`))
      head.append(titleCol)
      const foot = node('div', undefined, 'card-foot')
      foot.append(
        node('small', `Project: ${club.project}`),
        button('View Club Profile', () => {
          setupEditor(`${club.name} — Society Profile`, [
            node('p', `${club.cat} · ${club.lead}`, 'pill open'),
            node('p', club.desc),
            node('p', `Active Initiative: ${club.project}`),
            node('p', 'Sample society directory record.', 'reg-summary')
          ])
        }, 'quiet')
      )
      card.append(head, node('p', club.desc, 'reg-summary'), foot)
      grid.append(card)
    }
  }
  qInput.addEventListener('input', drawClubs)
  catSel.addEventListener('change', drawClubs)
  drawClubs()
  stage.append(spotlight, dirPanel, grid)
}

// H. Digital Achievement Passport — Personal Portfolio
const SAMPLE_ACHIEVEMENTS = [
  { title: 'Hackathon Participation', event: 'AcroTech Hackathon', role: 'Finalist Squad Member', date: 'Oct 2026', hours: '24 hrs' },
  { title: 'Technical Workshop', event: 'Cloud & Embedded Systems Lab', role: 'Hands-on Attendee', date: 'Nov 2026', hours: '6 hrs' },
  { title: 'Volunteer Recognition', event: 'Orientation & Registration Desk', role: 'Verified Volunteer Shift', date: 'Aug 2026', hours: '16 hrs' },
  { title: 'Campus Leadership', event: 'Department Technical Coordinator', role: 'Student Track Lead', date: 'Sep 2026', hours: '40 hrs' },
  { title: 'Innovation Challenge', event: 'AITR Prototype Showcase', role: 'Top 5 Concept Entry', date: 'Jan 2027', hours: '12 hrs' }
]

function renderAchievementPassportModule(stage) {
  stage.append(modulePageHeader(
    'Digital Achievement Passport',
    'Student portfolio consolidating participation milestones, leadership roles, and recognition records.'
  ))

  const hero = node('section', undefined, 'passport-hero')
  const left = node('div', undefined, 'stack')
  const pills = node('div', undefined, 'detail-pills')
  for (const sk of ['Full-Stack Web', 'Robotics Prototyping', 'Event Operations', 'Technical Writing']) pills.append(node('span', sk, 'pill open'))
  const bar = node('div', undefined, 'seat-bar')
  const fill = node('span')
  fill.style.width = '82%'
  bar.append(fill)
  left.append(
    node('span', 'Acropolis Institute of Technology & Research · Student Portfolio', 'pill submitted'),
    node('h2', actor?.name || 'Student Portfolio'),
    node('p', `${[actor?.department || 'B.Tech CSE', actor?.year_label || '3rd Year'].join(' · ')} · Profile Completion: 82%`),
    bar,
    pills
  )

  const right = node('div', undefined, 'passport-kpis')
  for (const [val, lbl] of [['5', 'Achievements'], ['24 hrs', 'Volunteer Hours'], ['2', 'Leadership Roles'], ['4', 'Events Completed']]) {
    const k = node('div', undefined, 'passport-kpi')
    k.append(node('strong', val), node('span', lbl))
    right.append(k)
  }
  hero.append(left, right)

  const split = node('div', undefined, 'grid-2')
  const timelinePanel = previewCardPanel('Participation & Volunteer Timeline', 'Chronological engagement summary', 'Sample Data')
  const tl = node('ul', undefined, 'timeline')
  for (const item of SAMPLE_ACHIEVEMENTS) {
    const li = node('li')
    li.append(node('span', item.date, 'timeline-time'), node('span', `${item.event} — ${item.role} (${item.hours})`))
    tl.append(li)
  }
  timelinePanel.append(tl)

  const skillsPanel = previewCardPanel('Leadership & Verified Contributions', 'Highlights across campus clubs and events', 'Sample Data')
  const skillBody = node('div', undefined, 'panel-body')
  for (const [head, body] of [
    ['Technical Track Coordination', 'Led setup checklists and participant onboarding for department workshops.'],
    ['Gate & Hospitality Volunteering', 'Completed 16 hours across student check-in desks and speaker reception.'],
    ['Inter-College Sprint Finalist', 'Built and pitched a working campus utility prototype within 24 hours.']
  ]) {
    const item = node('div', undefined, 'metric-card')
    item.append(node('strong', head), node('p', body, 'reg-summary'))
    skillBody.append(item)
  }
  skillsPanel.append(skillBody)
  split.append(timelinePanel, skillsPanel)

  const certPanel = previewCardPanel('Certificate & Recognition Gallery', 'Illustrative award credentials', 'Sample Data')
  const certGrid = node('div', undefined, 'grid-3')
  for (const cert of SAMPLE_ACHIEVEMENTS) {
    const card = node('article', undefined, 'cert-card')
    const foot = node('div', undefined, 'card-foot')
    foot.append(
      node('small', 'Sample Record'),
      button('View Achievement', () => {
        setPreviewNotice(`Displaying sample achievement record for "${cert.title}" (downloads and cryptographic verification are not active).`)
        setupEditor(`Achievement Record — ${cert.title}`, [
          node('p', 'Acropolis Institute of Technology & Research · Sample Credential', 'pill open'),
          node('p', `Title: ${cert.title}`),
          node('p', `Event: ${cert.event}`),
          node('p', `Role & Date: ${cert.role} · ${cert.date}`),
          node('p', 'Note: Sample portfolio card shown for visual demonstration.', 'reg-summary')
        ])
      }, 'quiet')
    )
    card.append(
      node('span', 'Acropolis Campus Record', 'cert-issuer'),
      node('h3', cert.title),
      node('p', cert.event, 'reg-summary'),
      node('small', `${cert.role} · ${cert.date}`),
      foot
    )
    certGrid.append(card)
  }
  const certBody = node('div', undefined, 'panel-body')
  certBody.append(certGrid)
  certPanel.append(certBody)
  stage.append(hero, split, certPanel)
}

// I. Budget & Expense Intelligence — Interactive Allocation & Overrun Analyzer
const formatInr = amt => '₹' + Math.round(Number(amt) || 0).toLocaleString('en-IN')

function renderBudgetModule(stage) {
  let totalBudgetVal = 100000
  let attendeesVal = 250
  let categoryVal = 'Hackathon'
  let categories = generateBudgetAllocations(totalBudgetVal, categoryVal, 0.72)
  let lastAnalysis = analyzeBudget({ total_budget: totalBudgetVal, expected_attendees: attendeesVal, categories })

  const reportBtn = button('Preview Budget Report', () => {
    const a = lastAnalysis
    setPreviewNotice('Demo Mode (Simulated AI): Local INR budget report opened. No ledger writes occur.')
    setupEditor('Club Budget Intelligence — INR', [
      node('p', `Demo Mode · ${a.totalOverspent ? 'Overspend Detected' : 'Within Budget'}`, 'pill ' + (a.totalOverspent ? 'blocked' : 'demo-tag')),
      node('p', `Event Cap: ${formatInr(a.totalBudget)} · Allocated: ${formatInr(a.totalAllocated)} · Spent: ${formatInr(a.totalSpent)} (${a.overallUtilPct}% utilized).`),
      node('p', `Remaining Balance: ${a.remaining >= 0 ? formatInr(a.remaining) : `-${formatInr(Math.abs(a.remaining))}`} · Cost/Attendee: ${formatInr(a.costPerAttendee)}`),
      node('p', `Top Recommendation: ${a.recommendations[0] || 'Keep monitoring category burn.'}`, 'reg-summary')
    ])
  }, 'primary')

  stage.append(modulePageHeader(
    'Budget & Expense Intelligence',
    'Generate category allocations from your total event budget, adjust category spend, and detect overspending automatically.',
    { sample: false, rightNode: node('span', 'Demo Mode · Simulated AI', 'pill demo-tag') }
  ))

  const configPanel = autopilotBadgePanel(
    'Budget & Category Controls',
    'Set total event budget and category to generate allocations, or edit line items below',
    'Local Simulation',
    'pill demo-tag'
  )
  configPanel.querySelector('.panel-top').append(reportBtn)

  const configBody = node('form', undefined, 'panel-body')
  const ctrlGrid = node('div', undefined, 'grid-3')

  const totalBudgetIn = node('input')
  totalBudgetIn.type = 'number'
  totalBudgetIn.min = '0'
  totalBudgetIn.step = '500'
  totalBudgetIn.value = String(totalBudgetVal)

  const attendeesIn = node('input')
  attendeesIn.type = 'number'
  attendeesIn.min = '1'
  attendeesIn.value = String(attendeesVal)

  const catSel = node('select')
  for (const c of ['Hackathon', 'Technical Workshop', 'Seminar / Conference', 'Cultural Showcase', 'Sports Tournament']) {
    const o = node('option', c)
    o.value = c
    catSel.append(o)
  }
  catSel.value = categoryVal

  const wrapLbl = (txt, el) => {
    const l = node('label', txt)
    l.append(el)
    return l
  }
  ctrlGrid.append(
    wrapLbl('Total Event Budget (INR)', totalBudgetIn),
    wrapLbl('Expected Attendees', attendeesIn),
    wrapLbl('Event Category', catSel)
  )

  const btnRow = node('div', undefined, 'autopilot-form-actions')
  const allocBtn = node('button', 'Auto-Allocate Budget', 'primary')
  allocBtn.type = 'submit'
  const overspendBtn = button('Simulate Overspend', () => {
    totalBudgetVal = Math.max(1000, Number(totalBudgetIn.value) || 100000)
    attendeesVal = Math.max(1, Number(attendeesIn.value) || 250)
    categoryVal = catSel.value
    categories = generateBudgetAllocations(totalBudgetVal, categoryVal, 0.85)
    if (categories[0]) categories[0].spent = Math.round(categories[0].allocated * 1.25)
    if (categories[1]) categories[1].spent = Math.round(categories[1].allocated * 1.32)
    redrawDashboard(true)
    setPreviewNotice('Demo Mode (Simulated AI): Simulated category overspending — check alerts and orange bars below.')
  }, 'quiet')
  btnRow.append(allocBtn, overspendBtn)
  configBody.append(ctrlGrid, btnRow)
  configPanel.append(configBody)

  const kpis = node('div', undefined, 'metrics')
  const alertsPanel = autopilotBadgePanel('Overspending & Variance Alerts', 'Real-time rule checks across category caps', 'Status', 'pill open')
  alertsPanel.classList.add('budget-alert-banner')
  const alertsBody = node('div', undefined, 'panel-body')
  const chartSplit = node('div', undefined, 'grid-2')
  const chartPanel = autopilotBadgePanel('Category Budget vs Actual Spend', 'Charcoal = Allocated · Cobalt = Within Cap · Orange = Overspent', 'Demo Mode', 'pill demo-tag')
  const bars = node('div', undefined, 'bar-list')
  chartPanel.append(bars)

  const distPanel = autopilotBadgePanel('Spend Distribution & Recommendations', 'Share of total expenditure & cost actions')
  const distBody = node('div', undefined, 'panel-body')
  distPanel.append(distBody)
  chartSplit.append(chartPanel, distPanel)

  const tablePanel = autopilotBadgePanel('Editable Category Allocation & Spend', 'Edit Allocated or Actual Spent values directly to recalculate live', 'Interactive')
  const tblWrap = node('div', undefined, 'table-wrap')
  const table = node('table', undefined, 'data-table')
  const thead = node('thead')
  const hr = node('tr')
  for (const h of ['Category', 'Allocated (INR)', 'Actual Spent (INR)', 'Utilization', 'Status', 'Focus Items']) hr.append(node('th', h))
  thead.append(hr)
  const tbody = node('tbody')
  table.append(thead, tbody)
  tblWrap.append(table)
  tablePanel.append(tblWrap)

  const redrawDashboard = (rebuildTable = false) => {
    lastAnalysis = analyzeBudget({
      total_budget: totalBudgetVal,
      expected_attendees: attendeesVal,
      categories
    })
    const a = lastAnalysis

    kpis.replaceChildren()
    for (const [title, val, sub] of [
      ['Event Budget Cap', formatInr(a.totalBudget), `${categoryVal} · ${attendeesVal} attendees`],
      ['Total Allocated', formatInr(a.totalAllocated), a.totalAllocated > a.totalBudget ? `Over cap by ${formatInr(a.totalAllocated - a.totalBudget)}` : 'Within event budget cap'],
      ['Total Expenditure', formatInr(a.totalSpent), `${a.overallUtilPct}% utilized · ${formatInr(a.costPerAttendee)}/attendee`],
      ['Remaining Balance', a.remaining >= 0 ? formatInr(a.remaining) : `-${formatInr(Math.abs(a.remaining))}`, a.remaining < 0 ? 'Budget overrun detected' : 'Available reserve']
    ]) {
      const k = node('article', undefined, 'metric')
      k.append(node('h2', title), node('strong', val), node('span', sub))
      kpis.append(k)
    }

    alertsBody.replaceChildren()
    alertsPanel.classList.toggle('is-overspent', a.totalOverspent)
    const alertBadge = alertsPanel.querySelector('.panel-top .pill')
    if (a.totalOverspent) {
      alertBadge.className = 'pill blocked'
      alertBadge.textContent = 'Overspend Detected'
    } else if (a.alerts.length) {
      alertBadge.className = 'pill submitted'
      alertBadge.textContent = 'Watchlist'
    } else {
      alertBadge.className = 'pill approved'
      alertBadge.textContent = 'Healthy'
    }

    if (!a.alerts.length) {
      alertsBody.append(node('p', 'All categories are within allocated budgets with healthy remaining reserve.', 'reg-summary'))
    } else {
      const alertGrid = node('div', undefined, 'grid-2')
      for (const al of a.alerts) {
        const sevCls = al.severity === 'High' ? 'sev-high' : 'sev-medium'
        const card = node('article', undefined, `risk-card ${sevCls}`)
        const top = node('div', undefined, 'card-head')
        top.append(node('strong', al.title), node('span', al.severity, 'pill ' + (al.severity === 'High' ? 'blocked' : 'submitted')))
        card.append(top, node('p', al.detail, 'reg-summary'))
        alertGrid.append(card)
      }
      alertsBody.append(alertGrid)
    }

    const maxScale = Math.max(1, ...a.categories.map(c => Math.max(c.allocated, c.spent)))
    bars.replaceChildren()
    for (const d of a.categories) {
      const row = node('div', undefined, 'dual-bar-row')
      const head = node('div', undefined, 'bar-head')
      head.append(
        node('span', `${d.dept} (${d.utilPct}% used${d.overspent ? ' · OVERSPENT' : ''})`),
        node('strong', `${formatInr(d.spent)} / ${formatInr(d.allocated)}`)
      )
      const dual = node('div', undefined, 'dual-bars')
      const t1 = node('div', undefined, 'bar-track-sm')
      const f1 = node('div', undefined, 'bar-fill-allocated')
      f1.style.width = `${Math.round((d.allocated / maxScale) * 100)}%`
      t1.append(f1)
      const t2 = node('div', undefined, 'bar-track-sm')
      const f2 = node('div', undefined, d.overspent ? 'bar-fill-over' : 'bar-fill-actual')
      f2.style.width = `${Math.round((d.spent / maxScale) * 100)}%`
      t2.append(f2)
      dual.append(t1, t2)
      row.append(head, dual)
      bars.append(row)
    }

    distBody.replaceChildren()
    const segBar = node('div', undefined, 'cost-dist-bar')
    const legend = node('div', undefined, 'cost-legend')
    const spentBase = Math.max(1, a.totalSpent)
    for (const d of a.categories) {
      const share = Math.round((d.spent / spentBase) * 100)
      const seg = node('span')
      seg.style.width = `${share}%`
      seg.style.background = d.overspent ? '#d9480f' : d.color
      segBar.append(seg)
      const lg = node('span')
      const dot = node('i', undefined, 'cost-dot')
      dot.style.background = d.overspent ? '#d9480f' : d.color
      lg.append(dot, document.createTextNode(`${d.dept} (${share}%)`))
      legend.append(lg)
    }
    const recList = node('ul', undefined, 'checklist-notes')
    for (const tip of a.recommendations) recList.append(node('li', tip))
    distBody.append(segBar, legend, node('h3', 'Cost & Rebalancing Recommendations'), recList)

    if (rebuildTable) {
      tbody.replaceChildren()
      a.categories.forEach((d, idx) => {
        const tr = node('tr')

        const allocTd = node('td')
        const allocInput = node('input')
        allocInput.type = 'number'
        allocInput.min = '0'
        allocInput.step = '500'
        allocInput.value = String(d.allocated)
        allocInput.setAttribute('aria-label', `${d.dept} allocated INR`)

        const spentTd = node('td')
        const spentInput = node('input')
        spentInput.type = 'number'
        spentInput.min = '0'
        spentInput.step = '500'
        spentInput.value = String(d.spent)
        spentInput.setAttribute('aria-label', `${d.dept} spent INR`)

        const utilTd = node('td', `${d.utilPct}%`)
        const stTd = node('td')
        const updateRowBadges = rowAnalysis => {
          const item = rowAnalysis.categories[idx]
          utilTd.textContent = `${item.utilPct}%`
          stTd.replaceChildren(node(
            'span',
            item.overspent ? 'Overspent' : (item.highBurn ? 'Near Cap' : 'On Track'),
            'pill ' + (item.overspent ? 'blocked' : (item.highBurn ? 'submitted' : 'open'))
          ))
        }

        allocInput.addEventListener('input', () => {
          categories[idx].allocated = Math.max(0, Number(allocInput.value) || 0)
          redrawDashboard(false)
          updateRowBadges(lastAnalysis)
        })
        spentInput.addEventListener('input', () => {
          categories[idx].spent = Math.max(0, Number(spentInput.value) || 0)
          redrawDashboard(false)
          updateRowBadges(lastAnalysis)
        })

        allocTd.append(allocInput)
        spentTd.append(spentInput)
        updateRowBadges(a)
        tr.append(node('td', d.dept), allocTd, spentTd, utilTd, stTd, node('td', d.note))
        tbody.append(tr)
      })
    }
  }

  configBody.addEventListener('submit', e => {
    e.preventDefault()
    totalBudgetVal = Math.max(0, Number(totalBudgetIn.value) || 0)
    attendeesVal = Math.max(1, Number(attendeesIn.value) || 1)
    categoryVal = catSel.value
    categories = generateBudgetAllocations(totalBudgetVal, categoryVal, 0.72)
    redrawDashboard(true)
    setPreviewNotice(`Demo Mode (Simulated AI): Generated ${categoryVal} allocation for ${formatInr(totalBudgetVal)} across ${categories.length} categories.`)
  })

  alertsPanel.append(alertsBody)
  redrawDashboard(true)
  stage.append(configPanel, kpis, alertsPanel, chartSplit, tablePanel)
}

// J. Campus Opportunity Engine — Unstop-Style Discovery Feed
const SAMPLE_OPPORTUNITIES = [
  { title: 'National Innovation Challenge', cat: 'Competitions', deadline: '28 Jan 2027', tag: 'Featured', featured: true, org: 'Innovation Cell', desc: 'Submit interdisciplinary engineering prototypes for regional showcase screening and mentor evaluation.' },
  { title: 'Campus Startup Pitch', cat: 'Entrepreneurship', deadline: '10 Feb 2027', tag: 'Featured', featured: true, org: 'E-Cell AITR', desc: '5-minute founder pitch deck review with alumni mentors, unit economics Q&A, and incubation jury.' },
  { title: 'AI Skills Workshop', cat: 'Workshops', deadline: '03 Feb 2027', tag: 'Recommended', featured: false, org: 'Coding Club', desc: 'Hands-on technical session covering prompt evaluation, API hygiene, and structured outputs.' },
  { title: 'Robotics Competition', cat: 'Hackathons', deadline: '18 Feb 2027', tag: 'Inter-College', featured: false, org: 'Robotics Club', desc: 'Autonomous navigation arena challenge for student hardware fabrication squads.' },
  { title: 'Student Volunteer Program', cat: 'Volunteering', deadline: '22 Feb 2027', tag: 'Club Drive', featured: false, org: 'Campus Operations', desc: 'Open call for hospitality, media documentation, and event-day registration coordinators.' },
  { title: 'Web Development Bootcamp', cat: 'Workshops', deadline: '02 Mar 2027', tag: 'Beginner Friendly', featured: false, org: 'Technical Society', desc: 'Two-day semantic HTML, Swiss CSS grid systems, and modular JavaScript build sprint.' }
]

function renderOpportunityModule(stage) {
  stage.append(modulePageHeader(
    'Campus Opportunity Engine',
    'Discover featured competitions, skill bootcamps, startup cohorts, and student society recruitment across AITR.'
  ))

  const featGrid = node('div', undefined, 'grid-2')
  for (const opp of SAMPLE_OPPORTUNITIES.filter(o => o.featured)) {
    const card = node('article', undefined, 'opp-featured-card')
    const top = node('div', undefined, 'card-head')
    top.append(node('span', `${opp.tag} · ${opp.cat}`, 'pill submitted'), node('span', `Closes ${opp.deadline}`, 'pill blocked'))
    const foot = node('div', undefined, 'card-foot')
    foot.append(
      node('small', `Hosted by ${opp.org}`),
      button('Explore Opportunity', () => {
        setPreviewNotice(`Viewing details for "${opp.title}" (sample discovery card). Use Explore Events for live event registration.`)
        setupEditor(opp.title, [
          node('p', `${opp.cat} · Hosted by ${opp.org}`, 'pill submitted'),
          node('p', `Target Deadline: ${opp.deadline}`),
          node('p', opp.desc),
          node('p', 'Live registrations and volunteer signups are handled inside Explore Events.', 'reg-summary')
        ])
      }, 'primary')
    )
    card.append(top, node('h3', opp.title), node('p', opp.desc, 'reg-summary'), foot)
    featGrid.append(card)
  }

  const filterPanel = previewCardPanel('Opportunity Discovery Feed', 'Search by title, club host, or filter by discipline', 'Sample Data')
  const bar = node('div', undefined, 'toolbar')
  const searchInput = node('input')
  searchInput.type = 'search'
  searchInput.placeholder = 'Search competitions, workshops, volunteering...'
  let activeCat = 'All'
  const catChips = node('div', undefined, 'toolbar-flush')
  const cats = ['All', 'Competitions', 'Workshops', 'Entrepreneurship', 'Hackathons', 'Volunteering']
  const grid = node('div', undefined, 'grid-3')

  const drawOpps = () => {
    const q = searchInput.value.trim().toLowerCase()
    const filtered = SAMPLE_OPPORTUNITIES.filter(item => {
      const catOk = activeCat === 'All' || item.cat === activeCat
      const qOk = !q || item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q) || item.org.toLowerCase().includes(q)
      return catOk && qOk
    })
    grid.replaceChildren()
    if (!filtered.length) {
      grid.append(node('p', 'No opportunities match your current search or category filter.', 'empty panel'))
      return
    }
    for (const opp of filtered) {
      const card = node('article', undefined, 'metric-card')
      const top = node('div', undefined, 'card-head')
      top.append(node('span', opp.cat, 'pill open'), node('span', opp.tag, 'pill submitted'))
      const foot = node('div', undefined, 'card-foot')
      foot.append(
        node('small', `Deadline: ${opp.deadline}`),
        button('Explore Opportunity', () => {
          setPreviewNotice(`Viewing details for "${opp.title}" (sample discovery feed).`)
          setupEditor(opp.title, [
            node('p', `${opp.cat} · ${opp.org}`, 'pill submitted'),
            node('p', `Target Deadline: ${opp.deadline}`),
            node('p', opp.desc),
            node('p', 'Live registrations are handled through Explore Events.', 'reg-summary')
          ])
        }, 'quiet')
      )
      card.append(top, node('h3', opp.title), node('small', opp.org), node('p', opp.desc, 'reg-summary'), foot)
      grid.append(card)
    }
    for (const b of catChips.children) b.setAttribute('aria-pressed', String(b.textContent === activeCat))
  }

  for (const c of cats) {
    catChips.append(button(c, () => { activeCat = c; drawOpps() }, 'quiet'))
  }
  searchInput.addEventListener('input', drawOpps)
  bar.append(searchInput, catChips)
  filterPanel.append(bar)
  drawOpps()
  stage.append(featGrid, filterPanel, grid)
}

function openPreviewModule(moduleId) {
  const visible = getVisiblePreviewModules()
  if (!visible.length) return
  const targetId = moduleId === 'tools-overview' && getPreviewRoleKey() === 'admin'
    ? 'tools-overview'
    : (visible.some(m => m.id === moduleId) ? moduleId : visible[0].id)
  activePreviewId = targetId
  hideAllSurfaces()
  byId('preview-shell').hidden = false
  setPreviewNotice('')
  byId('preview-account-name').textContent = actor.name
  byId('preview-account-role').textContent = actor.role
  byId('preview-avatar').textContent = actor.name[0]
  populatePreviewGroups(byId('preview-sidebar-nav'), id => openPreviewModule(id), targetId)

  const mod = PREVIEW_MODULES.find(m => m.id === targetId)
  byId('preview-overline').textContent = targetId === 'tools-overview'
    ? 'CAMPUS TOOLS / DIRECTORY OVERVIEW'
    : `CAMPUS TOOLS / ${(mod?.title || 'TOOLS').toUpperCase()}`
  byId('preview-role-tag').textContent = `${actor.name} · ${actor.role}`

  const stage = byId('preview-stage')
  stage.replaceChildren()
  restartAnimation(stage)
  if (targetId === 'tools-overview') renderAdminToolsOverview(stage)
  else if (targetId === 'ai-autopilot') renderAutopilotModule(stage)
  else if (targetId === 'ai-matching') renderVolunteerMatchingModule(stage)
  else if (targetId === 'ai-meeting') renderMeetingModule(stage)
  else if (targetId === 'ai-risk') renderRiskModule(stage)
  else if (targetId === 'qr-attendance') renderQrAttendanceModule(stage)
  else if (targetId === 'resource-booking') renderResourceBookingModule(stage)
  else if (targetId === 'club-collab') renderClubCollabModule(stage)
  else if (targetId === 'achievement-passport') renderAchievementPassportModule(stage)
  else if (targetId === 'budget-intel') renderBudgetModule(stage)
  else if (targetId === 'opportunity-engine') renderOpportunityModule(stage)
}

try {
  const person = await api('session')
  await handleAuthenticated(person)
} catch (error) {
  if (error.status === 401) await openPortal()
  else {
    await openPortal()
    reportPortal(error)
  }
}
