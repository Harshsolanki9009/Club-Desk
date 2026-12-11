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
    byId(id).hidden = section !== key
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
    byId(tab.dataset.view).hidden = !active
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
    byId(btn.dataset.adminView).hidden = !active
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
  const id = event.target.dataset.account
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

function makeReadinessGauge(pct) {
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
  arc.setAttribute('stroke', '#1d4ed8')
  arc.setAttribute('stroke-width', '10')
  arc.setAttribute('stroke-dasharray', `${(circ * pct) / 100} ${circ}`)
  arc.setAttribute('transform', 'rotate(-90 60 60)')
  const txt = document.createElementNS(ns, 'text')
  txt.setAttribute('x', '60')
  txt.setAttribute('y', '66')
  txt.setAttribute('text-anchor', 'middle')
  txt.setAttribute('font-size', '22')
  txt.setAttribute('font-weight', '800')
  txt.setAttribute('fill', '#111214')
  txt.textContent = `${pct}%`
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
    top.append(node('span', cat?.label || mod.cat, 'pill open'), node('span', 'Sample Data', 'pill sample-tag'))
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

// A. AI Event Autopilot — Two-Pane Planning Workspace
const SAMPLE_AUTOPILOT_DEPTS = [
  { name: 'Technical Team', leads: '2 Leads · 8 Volunteers', scope: 'Wi-Fi load testing, judging portal setup, power backup & mentor desk.' },
  { name: 'Design Team', leads: '1 Lead · 4 Volunteers', scope: 'Stage backdrop, directional wayfinding, participant badges & slide decks.' },
  { name: 'Marketing Team', leads: '2 Leads · 5 Volunteers', scope: 'Inter-college outreach, department notices & schedule announcements.' },
  { name: 'Sponsorship Team', leads: '1 Lead · 3 Volunteers', scope: 'Partner deliverable checklist, booth branding & sponsor demo slots.' },
  { name: 'Hospitality Team', leads: '2 Leads · 6 Volunteers', scope: 'Guest faculty welcome, overnight hydration/meals & rest zones.' },
  { name: 'Operations Team', leads: '2 Leads · 7 Volunteers', scope: 'Registration gate flow, ID verification, hardware kits & AV sync.' }
]

const SAMPLE_AUTOPILOT_TASKS = [
  { task: 'Confirm Main Auditorium & 3 seminar labs reservation', dept: 'Operations Team', deadline: '18 Days Before Event', priority: 'High' },
  { task: 'Finalize hackathon problem statements with AITR faculty panel', dept: 'Technical Team', deadline: '14 Days Before Event', priority: 'High' },
  { task: 'Publish registration banner across department notice boards', dept: 'Marketing Team', deadline: '12 Days Before Event', priority: 'Medium' },
  { task: 'Lock catering schedule for 24-hour sprint checkpoints', dept: 'Hospitality Team', deadline: '7 Days Before Event', priority: 'Medium' },
  { task: 'Prepare participant lanyards & table numbers', dept: 'Design Team', deadline: '4 Days Before Event', priority: 'Low' },
  { task: 'Dry-run projector, mic & live scoreboard sync', dept: 'Technical Team', deadline: '1 Day Before Event', priority: 'High' }
]

const SAMPLE_AUTOPILOT_TIMELINE = [
  { time: 'Day 1 · 08:30', detail: 'Gate check-in & kit distribution (Operations + Hospitality)' },
  { time: 'Day 1 · 10:00', detail: 'Inauguration keynote & problem statement release (Technical)' },
  { time: 'Day 1 · 14:30', detail: 'Mentor Round 1 architecture checkpoint across 6 tracks' },
  { time: 'Day 1 · 21:00', detail: 'Midnight prototype freeze rehearsal & refreshment service' },
  { time: 'Day 2 · 09:00', detail: 'Final repository submission cutoff & jury evaluation pitches' },
  { time: 'Day 2 · 15:30', detail: 'Closing showcase & felicitation ceremony' }
]

function renderAutopilotModule(stage) {
  stage.append(modulePageHeader(
    'AI Event Autopilot',
    'Draft structured event blueprints, team splits, milestone schedules, and planning recommendations.'
  ))

  const workspace = node('div', undefined, 'autopilot-workspace')
  const configPanel = previewCardPanel('Event Configuration', 'Adjust planning parameters below')
  const formBody = node('form', undefined, 'panel-body')

  const titleInput = node('input')
  titleInput.value = 'AcroTech Hackathon 2027'
  const typeSelect = node('select')
  for (const opt of ['24-Hour Hackathon', 'Technical Symposium', 'Hands-on Workshop', 'Inter-College Tech Fest']) {
    const o = node('option', opt)
    o.value = opt
    typeSelect.append(o)
  }
  const partInput = node('input')
  partInput.type = 'number'
  partInput.value = '300'
  const durSelect = node('select')
  for (const d of ['24 Hours (2 Days)', '1 Day (8 Hours)', '3-Day Summit']) {
    const o = node('option', d)
    o.value = d
    durSelect.append(o)
  }
  const objArea = node('textarea')
  objArea.rows = 4
  objArea.value = 'Host a multi-disciplinary campus hackathon bringing engineering students together to build practical civic, campus, and AI prototypes.'

  const wrapField = (lbl, el) => {
    const label = node('label', lbl)
    label.append(el)
    return label
  }

  const outputWrap = node('div', undefined, 'stack')
  const renderBlueprint = (customTitle, customType, customParticipants, customDuration) => {
    outputWrap.replaceChildren()
    const summaryPanel = previewCardPanel(`Blueprint: ${customTitle}`, `${customType} · ${customParticipants} expected participants · ${customDuration}`, 'Sample Plan')
    const sumBody = node('div', undefined, 'panel-body')
    const statsRow = node('div', undefined, 'grid-3')
    for (const [v, k] of [['6 Teams', 'Organizing Tracks'], ['35 Slots', 'Recommended Volunteers'], ['6 Milestones', 'Pre-Event Checkpoints']]) {
      const kpi = node('div', undefined, 'kpi-card')
      kpi.append(node('strong', v), node('span', k))
      statsRow.append(kpi)
    }
    const deptsGrid = node('div', undefined, 'dept-grid-3')
    for (const d of SAMPLE_AUTOPILOT_DEPTS) {
      const card = node('div', undefined, 'metric-card')
      card.append(node('strong', d.name), node('small', d.leads), node('p', d.scope, 'reg-summary'))
      deptsGrid.append(card)
    }
    sumBody.append(statsRow, node('h3', 'Recommended Organizing Departments'), deptsGrid)
    summaryPanel.append(sumBody)

    const taskPanel = previewCardPanel('Task Breakdown & Suggested Deadlines', 'Milestone deliverables mapped to organizing teams', 'Sample Data')
    const tblWrap = node('div', undefined, 'table-wrap')
    const table = node('table', undefined, 'data-table')
    const thead = node('thead')
    const hr = node('tr')
    for (const col of ['Task Deliverable', 'Department', 'Suggested Deadline', 'Priority']) hr.append(node('th', col))
    thead.append(hr)
    const tbody = node('tbody')
    for (const rowItem of SAMPLE_AUTOPILOT_TASKS) {
      const tr = node('tr')
      const priCell = node('td')
      priCell.append(node('span', rowItem.priority, 'pill ' + (rowItem.priority === 'High' ? 'blocked' : (rowItem.priority === 'Medium' ? 'submitted' : 'open'))))
      tr.append(node('td', rowItem.task), node('td', rowItem.dept), node('td', rowItem.deadline), priCell)
      tbody.append(tr)
    }
    table.append(thead, tbody)
    tblWrap.append(table)
    taskPanel.append(tblWrap)

    const bottomSplit = node('div', undefined, 'grid-2')
    const timePanel = previewCardPanel('Execution Timeline', 'Event-day runbook')
    const tl = node('ul', undefined, 'timeline')
    for (const item of SAMPLE_AUTOPILOT_TIMELINE) {
      const li = node('li')
      li.append(node('span', item.time, 'timeline-time'), node('span', item.detail))
      tl.append(li)
    }
    timePanel.append(tl)

    const recPanel = previewCardPanel('Planning Recommendations', 'Operational readiness guidance')
    const recs = node('ul', undefined, 'checklist-notes')
    for (const noteText of [
      'Open volunteer applications 14 days ahead for Technical & Operations desks.',
      'Pre-test backup LAN drops in Seminar Hall before team check-in begins.',
      'Hold a 10% buffer on badge printing, seating, and refreshment allotments.',
      'Confirm faculty jury slots 72 hours before inauguration.'
    ]) recs.append(node('li', noteText))
    const recBody = node('div', undefined, 'panel-body')
    recBody.append(recs)
    recPanel.append(recBody)
    bottomSplit.append(timePanel, recPanel)
    outputWrap.append(summaryPanel, taskPanel, bottomSplit)
  }

  const genBtn = button('Preview Sample Event Plan', () => {
    const t = titleInput.value.trim() || 'AcroTech Hackathon 2027'
    setPreviewNotice(`Sample blueprint refreshed for "${t}" using local sample data (no event was created in the database).`)
    renderBlueprint(t, typeSelect.value, partInput.value || '300', durSelect.value)
  }, 'primary')

  formBody.append(
    wrapField('Event Title', titleInput),
    wrapField('Event Format', typeSelect),
    node('div', undefined, 'two-col'),
    wrapField('Event Objective', objArea),
    genBtn
  )
  formBody.children[2].append(
    wrapField('Expected Participants', partInput),
    wrapField('Duration', durSelect)
  )
  configPanel.append(formBody)

  renderBlueprint('AcroTech Hackathon 2027', typeSelect.value, '300', durSelect.value)
  workspace.append(configPanel, outputWrap)
  stage.append(workspace)
}

// B. AI Volunteer Matching — Candidate Discovery & Comparison
const SAMPLE_CANDIDATES = [
  { initials: 'AJ', name: 'Aarav Jain', dept: 'CSE · 3rd Year', match: 96, role: 'Technical Team', avail: 'Full Weekend · High', tags: ['Technical Skills', 'Management'], skills: ['Node.js', 'Wi-Fi Diagnostics', 'Git Support'], exp: 'Coordinated judge portal during 2025 coding sprint.' },
  { initials: 'DP', name: 'Daksh Paliwal', dept: 'IT · 2nd Year', match: 92, role: 'Design & Stage', avail: 'Evenings & Day 1–2', tags: ['Design', 'Marketing'], skills: ['Swiss Typography', 'Signage Layout', 'Print Prepress'], exp: 'Designed orientation wayfinding banners and participant IDs.' },
  { initials: 'RS', name: 'Riya Sharma', dept: 'CSE · 4th Year', match: 90, role: 'Operations Lead', avail: 'Full Availability', tags: ['Management', 'Technical Skills'], skills: ['Desk Flow', 'Volunteer Rosters', 'Escalation Handling'], exp: 'Managed check-in queues for 400+ attendees at annual summit.' },
  { initials: 'AV', name: 'Ananya Verma', dept: 'ECE · 3rd Year', match: 88, role: 'Marketing & Outreach', avail: 'Weekdays + Event Days', tags: ['Marketing', 'Design'], skills: ['Copywriting', 'Campus Outreach', 'Photography'], exp: 'Led multi-club promotional campaign across 4 engineering blocks.' },
  { initials: 'MP', name: 'Meera Patel', dept: 'CSBS · 2nd Year', match: 85, role: 'Hospitality Desk', avail: 'Morning & Afternoon Shifts', tags: ['Management'], skills: ['Guest Coordination', 'Scheduling', 'Inventory Logs'], exp: 'Handled speaker check-in and kit distribution at Robotics Workshop.' }
]

function renderVolunteerMatchingModule(stage) {
  stage.append(modulePageHeader(
    'AI Volunteer Matching',
    'Evaluate candidate skill compatibility, shift availability, and suggested team placements.'
  ))

  const kpiStrip = node('div', undefined, 'metrics')
  for (const [lbl, val, sub] of [
    ['Candidates Screened', '5', 'Sample candidate pool'],
    ['Top Match Fit', '96%', 'Technical Team lead role'],
    ['High Availability', '3', 'Full-event availability'],
    ['Target Roles Covered', '5 / 6', 'Across event teams']
  ]) {
    const k = node('article', undefined, 'metric')
    k.append(node('h2', lbl), node('strong', val), node('span', sub))
    kpiStrip.append(k)
  }

  const filterPanel = previewCardPanel('Candidate Discovery & Comparison', 'Filter profiles by skill cluster or availability', 'Sample Data')
  let activeFilter = 'All'
  let searchQ = ''
  const selectedIds = new Set()
  const controls = node('div', undefined, 'toolbar')
  const searchInput = node('input')
  searchInput.type = 'search'
  searchInput.placeholder = 'Search candidate name, skill, or role...'
  controls.append(searchInput)
  const chipWrap = node('div', undefined, 'toolbar-flush')
  const filters = ['All', 'Technical Skills', 'Design', 'Marketing', 'Management', 'Availability']
  const grid = node('div', undefined, 'grid-3')

  const drawCards = () => {
    grid.replaceChildren()
    const visible = SAMPLE_CANDIDATES.filter(c => {
      const tagOk = activeFilter === 'All' || (activeFilter === 'Availability' ? c.avail.includes('Full') : c.tags.includes(activeFilter))
      const q = searchQ.trim().toLowerCase()
      const qOk = !q || c.name.toLowerCase().includes(q) || c.role.toLowerCase().includes(q) || c.skills.some(s => s.toLowerCase().includes(q))
      return tagOk && qOk
    })
    if (!visible.length) {
      grid.append(node('p', 'No sample candidates match the active search or filter.', 'empty panel'))
      return
    }
    for (const c of visible) {
      const card = node('article', undefined, 'metric-card' + (selectedIds.has(c.name) ? ' is-selected' : ''))
      const head = node('div', undefined, 'cand-top')
      head.append(node('span', c.initials, 'cand-avatar'))
      const nameCol = node('div')
      nameCol.append(node('h3', c.name), node('small', `${c.dept} · ${c.avail}`))
      head.append(nameCol)

      const meter = node('div', undefined, 'match-meter')
      const meterHead = node('div', undefined, 'bar-head')
      meterHead.append(node('span', `Suggested Role: ${c.role}`), node('span', `${c.match}% Match`))
      const track = node('div', undefined, 'match-track')
      const fill = node('div', undefined, 'match-fill')
      fill.style.width = `${c.match}%`
      track.append(fill)
      meter.append(meterHead, track)

      const pills = node('div', undefined, 'detail-pills')
      for (const s of c.skills) pills.append(node('span', s, 'pill open'))

      const foot = node('div', undefined, 'card-foot')
      foot.append(
        button(selectedIds.has(c.name) ? 'Shortlisted ✓' : 'Shortlist (Local)', () => {
          if (selectedIds.has(c.name)) selectedIds.delete(c.name)
          else selectedIds.add(c.name)
          setPreviewNotice('Candidate shortlist updated in local view only. Official approvals occur in Workspace → Volunteers & Shifts.')
          drawCards()
        }, 'quiet'),
        button('View Candidate Details', () => {
          setupEditor(`${c.name} — Candidate Profile`, [
            node('p', `Suggested Role: ${c.role} (${c.match}% Sample Match)`, 'pill submitted'),
            node('p', `Department & Year: ${c.dept}`),
            node('p', `Availability: ${c.avail}`),
            node('p', `Prior Experience: ${c.exp}`),
            node('p', 'Sample comparison profile only. Use Event Workspace to manage real volunteer records.', 'reg-summary')
          ])
        }, 'quiet')
      )
      card.append(head, meter, node('p', c.exp, 'reg-summary'), pills, foot)
      grid.append(card)
    }
    for (const btn of chipWrap.children) btn.setAttribute('aria-pressed', String(btn.textContent === activeFilter))
  }

  for (const f of filters) {
    chipWrap.append(button(f, () => { activeFilter = f; drawCards() }, 'quiet'))
  }
  searchInput.addEventListener('input', () => { searchQ = searchInput.value; drawCards() })
  controls.append(chipWrap)
  filterPanel.append(controls)
  drawCards()
  stage.append(kpiStrip, filterPanel, grid)
}

// C. Meeting-to-Execution — Summary & Action Task Board
const SAMPLE_MEETING_ACTIONS = [
  { id: 'act1', item: 'Verify 300-seat hall capacity & projector throw alignment', owner: 'Operations Lead', dept: 'Operations', deadline: 'Friday · 17:00', priority: 'High', done: true },
  { id: 'act2', item: 'Circulate volunteer call for Stage & Hospitality desks', owner: 'Riya Sharma', dept: 'Operations', deadline: 'Saturday · 12:00', priority: 'High', done: false },
  { id: 'act3', item: 'Confirm backup Wi-Fi router allocation with IT support', owner: 'Technical Team', dept: 'Technical', deadline: 'Monday · 15:00', priority: 'Medium', done: false },
  { id: 'act4', item: 'Finalize sponsor standee dimensions & print spec', owner: 'Design Team', dept: 'Design', deadline: 'Tuesday · 18:00', priority: 'Low', done: false }
]

function renderMeetingModule(stage) {
  stage.append(modulePageHeader(
    'Meeting-to-Execution',
    'Distill committee discussions into structured decisions, accountable owners, and actionable checklists.'
  ))

  const briefGrid = node('div', undefined, 'grid-2')
  const notesPanel = previewCardPanel('AcroTech Hackathon Planning Meeting', '14 Jan 2027 · Main Block Room 204 · 45 mins', 'Sample Data')
  const notesBody = node('div', undefined, 'panel-body')
  const drop = node('div', undefined, 'dropzone-placeholder')
  drop.append(
    node('strong', 'Drop Meeting Transcript or Audio Notes (.txt, .md)'),
    node('small', 'Upload simulation only — select to view sample extraction notice')
  )
  drop.addEventListener('click', () => {
    setPreviewNotice('Transcript upload is simulated in this sample view. Showing pre-loaded notes for AcroTech Hackathon Planning Meeting.')
  })
  const sampleNotesBox = node('textarea')
  sampleNotesBox.rows = 4
  sampleNotesBox.readOnly = true
  sampleNotesBox.value = 'Confirmed 6-track hackathon layout for AcroTech Hackathon 2027. Main Auditorium reserved provisionally pending AV check. Need 6 additional gate volunteers between 08:00 and 10:30 for team check-in.'
  const btnBar = node('div', undefined, 'toolbar-flush')
  btnBar.append(button('View Meeting Summary', () => {
    setPreviewNotice('Sample summary refreshed from local committee notes.')
    setupEditor('AcroTech Hackathon Planning Meeting — Summary', [
      node('p', 'Date: 14 Jan 2027 · Sample Notes Digest', 'pill submitted'),
      node('p', 'Organizing leads aligned on 4-student squad limits, split check-in counters, and two mentor review rounds on Day 1.'),
      node('p', '4 action items extracted across Operations, Technical, and Design tracks.', 'reg-summary')
    ])
  }, 'primary'))
  notesBody.append(drop, sampleNotesBox, btnBar)
  notesPanel.append(notesBody)

  const summaryPanel = previewCardPanel('Key Decisions Captured', 'Scannable outcomes from the committee sync')
  const decBody = node('div', undefined, 'panel-body')
  for (const [idx, title, desc] of [
    ['01', 'Team Cap Standardized', 'Retain 4-member maximum team cap across all 6 hackathon tracks.'],
    ['02', 'Split Check-In Counters', 'Run Alpha & Beta QR fast-track desks from 08:00 to 10:30.'],
    ['03', 'Checkpoint Cadence', 'Lock Mentor Round 1 at 14:30 and prototype freeze check at 21:00.']
  ]) {
    const dc = node('div', undefined, 'metric-card')
    dc.append(node('strong', `${idx} · ${title}`), node('p', desc, 'reg-summary'))
    decBody.append(dc)
  }
  summaryPanel.append(decBody)
  briefGrid.append(notesPanel, summaryPanel)

  const boardPanel = previewCardPanel('Extracted Action Items Board', 'Toggle completion locally to inspect execution flow', 'Sample Data')
  const localActions = SAMPLE_MEETING_ACTIONS.map(x => ({ ...x }))
  const tblWrap = node('div', undefined, 'table-wrap')
  const table = node('table', undefined, 'data-table')
  const thead = node('thead')
  const hr = node('tr')
  for (const col of ['Done', 'Action Item', 'Owner', 'Target Deadline', 'Priority', 'State']) hr.append(node('th', col))
  thead.append(hr)
  const tbody = node('tbody')

  const drawRows = () => {
    tbody.replaceChildren()
    for (const act of localActions) {
      const tr = node('tr')
      const chkTd = node('td')
      const chk = node('input')
      chk.type = 'checkbox'
      chk.checked = act.done
      chk.addEventListener('change', () => {
        act.done = chk.checked
        setPreviewNotice(`Updated local checklist state for "${act.item}" (not saved to backend).`)
        drawRows()
      })
      chkTd.append(chk)

      const itemTd = node('td')
      itemTd.append(node('strong', act.item), node('small', `Track: ${act.dept}`))
      const ownerTd = node('td')
      ownerTd.append(node('span', act.owner, 'owner-chip'))
      const priTd = node('td')
      priTd.append(node('span', act.priority, 'pill ' + (act.priority === 'High' ? 'blocked' : (act.priority === 'Medium' ? 'submitted' : 'open'))))
      const stTd = node('td')
      stTd.append(node('span', act.done ? 'Completed' : 'Pending', 'pill ' + (act.done ? 'approved' : 'open')))
      tr.append(chkTd, itemTd, ownerTd, node('td', act.deadline), priTd, stTd)
      tbody.append(tr)
    }
  }
  drawRows()
  table.append(thead, tbody)
  tblWrap.append(table)
  boardPanel.append(tblWrap)
  stage.append(briefGrid, boardPanel)
}

// D. Event Risk Predictor — Analytics & Risk Monitoring Dashboard
const SAMPLE_RISKS = [
  { title: 'Volunteer shortage at morning gate check-in', sev: 'High', cls: 'sev-high', area: 'Staffing', detail: 'Shift window 08:00–10:00 shows 4 unassigned gate slots.', action: 'Publish targeted volunteer call to 2nd-year CSE/IT cohorts.' },
  { title: 'Sponsorship confirmation pending', sev: 'High', cls: 'sev-high', area: 'Partnerships', detail: 'Print backdrop deliverables awaiting final partner logo sign-off.', action: 'Enforce 48-hour creative cutoff before print release.' },
  { title: 'Venue preparation incomplete', sev: 'Medium', cls: 'sev-medium', area: 'Facilities', detail: 'Power strip extension layout for Table Row C remains unverified.', action: 'Schedule campus electrician walkthrough 24 hours ahead.' },
  { title: 'Technical equipment not confirmed', sev: 'Medium', cls: 'sev-medium', area: 'AV & IT', detail: 'Two spare HDMI adapters and lapel mic packs need checkout confirmation.', action: 'Reserve backup AV pack through Campus Resource Booking.' },
  { title: 'Marketing activities behind schedule', sev: 'Low', cls: 'sev-low', area: 'Outreach', detail: 'Final reminder post for ECE & ME blocks pending circulation.', action: 'Distribute QR schedule poster via department coordinators.' }
]

function renderRiskModule(stage) {
  stage.append(modulePageHeader(
    'Event Risk Predictor',
    'Readiness telemetry, risk severity breakdown, staffing shortage tracking, and preventive mitigation steps.'
  ))

  const telemetry = node('div', undefined, 'risk-telemetry')
  const gauge = node('div', undefined, 'gauge-box')
  gauge.append(makeReadinessGauge(74), node('strong', 'Overall Readiness'), node('small', 'Moderate risk index (38/100) · Sample'))

  const kpiWrap = node('div', undefined, 'grid-2')
  for (const [title, val, pct, noteText] of [
    ['Volunteer Staffing Coverage', '31 / 35', 89, '4 gate slots short in morning shift'],
    ['Registration Pace', '216 / 300', 72, 'On track ahead of deadline'],
    ['Task Completion Rate', '18 / 24', 75, '6 tasks open across 3 teams'],
    ['Open Risk Blockers', '2 High · 2 Med', 45, 'Immediate attention recommended']
  ]) {
    const card = node('div', undefined, 'kpi-card')
    const bar = node('div', undefined, 'seat-bar')
    const fill = node('span')
    fill.style.width = `${pct}%`
    bar.append(fill)
    card.append(node('span', title), node('strong', val), bar, node('small', noteText))
    kpiWrap.append(card)
  }
  telemetry.append(gauge, kpiWrap)

  let sevFilter = 'All'
  const riskPanel = previewCardPanel('Risk Monitoring Matrix', 'Filter operational risks by severity', 'Sample Data')
  const bar = node('div', undefined, 'toolbar')
  const listWrap = node('div', undefined, 'panel-body')

  const drawRisks = () => {
    listWrap.replaceChildren()
    const items = SAMPLE_RISKS.filter(r => sevFilter === 'All' || r.sev === sevFilter)
    for (const r of items) {
      const card = node('article', undefined, `risk-card ${r.cls}`)
      const top = node('div', undefined, 'card-head')
      const badgeCls = r.sev === 'High' ? 'blocked' : (r.sev === 'Medium' ? 'submitted' : 'open')
      const pills = node('div', undefined, 'detail-pills')
      pills.append(node('span', r.area, 'pill open'), node('span', `${r.sev} Risk`, 'pill ' + badgeCls))
      top.append(node('h3', r.title), pills)
      const riskFoot = node('div', undefined, 'card-foot')
      riskFoot.append(button('Inspect Mitigation Plan', () => {
        setupEditor(`Mitigation Plan — ${r.title}`, [
          node('p', `${r.sev} Severity · Workstream: ${r.area}`, 'pill ' + badgeCls),
          node('p', `Observation: ${r.detail}`),
          node('p', `Recommended Action: ${r.action}`),
          node('p', 'Sample risk insight only — track real tasks and issues inside Event Workspace.', 'reg-summary')
        ])
      }, 'quiet'))
      card.append(
        top,
        node('p', r.detail),
        node('p', `Preventive Action: ${r.action}`, 'reg-summary'),
        riskFoot
      )
      listWrap.append(card)
    }
    for (const b of bar.children) b.setAttribute('aria-pressed', String(b.textContent === sevFilter))
  }

  for (const s of ['All', 'High', 'Medium', 'Low']) {
    bar.append(button(s, () => { sevFilter = s; drawRisks() }, 'quiet'))
  }
  riskPanel.append(bar, listWrap)
  drawRisks()
  stage.append(telemetry, riskPanel)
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
    passInput.style.width = '230px'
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

// I. Budget & Expense Intelligence — Financial Analytics Dashboard
const SAMPLE_BUDGET_DEPTS = [
  { dept: 'Technical', allocated: 75000, spent: 61500, color: '#111214', note: 'Server credits, hardware test kits & stage AV cables' },
  { dept: 'Hospitality', allocated: 65000, spent: 54000, color: '#1d4ed8', note: 'Faculty guest lunch & overnight participant refreshments' },
  { dept: 'Marketing', allocated: 40000, spent: 28000, color: '#25272b', note: 'Campus standees, poster prints & outreach collateral' },
  { dept: 'Logistics', allocated: 45000, spent: 22000, color: '#5a6069', note: 'Badge lanyards, table numbering & desk supplies' },
  { dept: 'Design', allocated: 25000, spent: 13000, color: '#d9480f', note: 'Directional signage & stage backdrop fabrication' }
]

const formatInr = amt => '₹' + Number(amt).toLocaleString('en-IN')

function renderBudgetModule(stage) {
  const reportBtn = button('Preview Budget Report', () => {
    setPreviewNotice('Sample INR financial report opened locally. No payments or accounting ledger writes occur.')
    setupEditor('Club Budget Summary — INR', [
      node('p', 'Sample Financial Summary · Read-Only', 'pill sample-tag'),
      node('p', 'Allocated: ₹2,50,000 · Expended: ₹1,78,500 · Remaining: ₹71,500 (71% utilized).'),
      node('p', 'Highest Spend Share: Technical (34%) and Hospitality (30%).'),
      node('p', 'Optimization Tip: Consolidate banner and standee print batches to save an estimated ₹6,500.', 'reg-summary')
    ])
  }, 'primary')

  stage.append(modulePageHeader(
    'Budget & Expense Intelligence',
    'Track event allocations, department expenditure ratios, and cost optimization opportunities in INR.',
    { rightNode: reportBtn }
  ))

  const kpis = node('div', undefined, 'metrics')
  for (const [title, val, sub] of [
    ['Allocated Budget', '₹2,50,000', 'Event season cap (Sample)'],
    ['Total Expenditure', '₹1,78,500', 'Recorded across 5 teams'],
    ['Remaining Balance', '₹71,500', '29% unspent reserve'],
    ['Budget Utilization', '71%', 'Within allocated threshold']
  ]) {
    const k = node('article', undefined, 'metric')
    k.append(node('h2', title), node('strong', val), node('span', sub))
    kpis.append(k)
  }

  const chartSplit = node('div', undefined, 'grid-2')
  const chartPanel = previewCardPanel('Department Budget vs Actual Spend', 'Charcoal = Allocated · Cobalt = Actual Spent', 'Sample Data')
  const bars = node('div', undefined, 'bar-list')
  for (const d of SAMPLE_BUDGET_DEPTS) {
    const utilPct = Math.round((d.spent / d.allocated) * 100)
    const row = node('div', undefined, 'dual-bar-row')
    const head = node('div', undefined, 'bar-head')
    head.append(node('span', `${d.dept} (${utilPct}% used)`), node('strong', `${formatInr(d.spent)} / ${formatInr(d.allocated)}`))
    const dual = node('div', undefined, 'dual-bars')
    const t1 = node('div', undefined, 'bar-track-sm')
    const f1 = node('div', undefined, 'bar-fill-allocated')
    f1.style.width = `${Math.round((d.allocated / 75000) * 100)}%`
    t1.append(f1)
    const t2 = node('div', undefined, 'bar-track-sm')
    const f2 = node('div', undefined, d.spent > d.allocated ? 'bar-fill-over' : 'bar-fill-actual')
    f2.style.width = `${Math.round((d.spent / 75000) * 100)}%`
    t2.append(f2)
    dual.append(t1, t2)
    row.append(head, dual)
    bars.append(row)
  }
  chartPanel.append(bars)

  const distPanel = previewCardPanel('Spend Distribution & Cost Insights', 'Share of ₹1,78,500 total expenditure')
  const distBody = node('div', undefined, 'panel-body')
  const segBar = node('div', undefined, 'cost-dist-bar')
  const legend = node('div', undefined, 'cost-legend')
  for (const d of SAMPLE_BUDGET_DEPTS) {
    const share = Math.round((d.spent / 178500) * 100)
    const seg = node('span')
    seg.style.width = `${share}%`
    seg.style.background = d.color
    segBar.append(seg)
    const lg = node('span')
    const dot = node('i', undefined, 'cost-dot')
    dot.style.background = d.color
    lg.append(dot, document.createTextNode(`${d.dept} (${share}%)`))
    legend.append(lg)
  }
  const recList = node('ul', undefined, 'checklist-notes')
  for (const tip of [
    'Batch Design and Marketing print orders together to reduce unit printing rates (~₹6,500 est. savings).',
    'Use campus-owned AV gear before renting external microphones (~₹4,200 est. savings).',
    'Finalize overnight catering headcounts 24h post registration close to avoid over-ordering.'
  ]) recList.append(node('li', tip))
  distBody.append(segBar, legend, node('h3', 'Cost-Saving Recommendations'), recList)
  distPanel.append(distBody)
  chartSplit.append(chartPanel, distPanel)

  const tablePanel = previewCardPanel('Department Expense Breakdown', 'Line-item allocation and utilization overview', 'Sample Data')
  const tblWrap = node('div', undefined, 'table-wrap')
  const table = node('table', undefined, 'data-table')
  const thead = node('thead')
  const hr = node('tr')
  for (const h of ['Department', 'Allocated', 'Actual Spent', 'Utilization', 'Primary Items']) hr.append(node('th', h))
  thead.append(hr)
  const tbody = node('tbody')
  for (const d of SAMPLE_BUDGET_DEPTS) {
    const tr = node('tr')
    const util = Math.round((d.spent / d.allocated) * 100)
    tr.append(node('td', d.dept), node('td', formatInr(d.allocated)), node('td', formatInr(d.spent)), node('td', `${util}%`), node('td', d.note))
    tbody.append(tr)
  }
  table.append(thead, tbody)
  tblWrap.append(table)
  tablePanel.append(tblWrap)
  stage.append(kpis, chartSplit, tablePanel)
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
