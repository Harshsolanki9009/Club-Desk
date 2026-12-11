/**
 * Club Desk — Deterministic Offline AI Demonstration Engine
 * Pure ES module shared between browser UI (public/app.js) and Node backend (src/ai.mjs).
 * Zero external dependencies, zero network calls, zero database side effects.
 */

function addDaysYmd(ymd, deltaDays) {
  const [y, m, d] = String(ymd || '').split('-').map(Number)
  if (!y || !m || !d) return ymd || ''
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function daysBetweenYmd(fromYmd, toYmd) {
  const [y1, m1, d1] = String(fromYmd || '').split('-').map(Number)
  const [y2, m2, d2] = String(toYmd || '').split('-').map(Number)
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 21
  const t1 = Date.UTC(y1, m1 - 1, d1)
  const t2 = Date.UTC(y2, m2 - 1, d2)
  return Math.round((t2 - t1) / 86400000)
}

export function parseBudgetText(rawBudget) {
  const text = String(rawBudget ?? '').trim()
  const lower = text.toLowerCase()
  const isUsd = /\$|\busd\b/i.test(text)
  const prefix = isUsd ? '$' : '₹'
  if (/^(free|none|zero|nil|no budget)$/i.test(lower)) {
    return { amount: 0, prefix, isFree: true, raw: text }
  }
  const match = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k|lakh|lakhs|l|cr)?/i)
  if (!match) {
    return { amount: 0, prefix, isFree: true, raw: text }
  }
  let value = Number(match[1])
  const unit = (match[2] || '').toLowerCase()
  if (unit === 'k') value *= 1000
  else if (unit === 'lakh' || unit === 'lakhs' || unit === 'l') value *= 100000
  else if (unit === 'cr') value *= 10000000
  const rounded = Math.max(0, Math.round(value))
  return { amount: rounded, prefix, isFree: rounded === 0, raw: text }
}

function formatMoney(amount, prefix = '₹') {
  const val = Math.max(0, Math.round(Number(amount) || 0))
  return prefix === '$'
    ? '$' + val.toLocaleString('en-US')
    : '₹' + val.toLocaleString('en-IN')
}

function detectEventArchetype(eventType, objectives) {
  const combined = `${eventType} ${objectives}`.toLowerCase()
  if (/hack|sprint|coding marathon|ideathon|buildathon/.test(combined)) return 'hackathon'
  if (/workshop|bootcamp|hands-on|lab|training/.test(combined)) return 'workshop'
  if (/seminar|symposium|lecture|talk|keynote|conference|panel|webinar/.test(combined)) return 'seminar'
  if (/pitch|startup|entrepreneur|e-cell|demo day|founder/.test(combined)) return 'pitch'
  if (/sport|tournament|cricket|football|badminton|athletic|match/.test(combined)) return 'sports'
  if (/cultural|fest|music|dance|drama|art|showcase/.test(combined)) return 'cultural'
  if (/competi|contest|quiz|debate|olympiad|robotics/.test(combined)) return 'competition'
  return 'general'
}

const ARCHETYPE_CONFIG = {
  hackathon: {
    label: 'Hackathon / Build Sprint',
    attendeePerVolunteer: 11,
    roles: [
      { role: 'Check-In & Registration Desk', weight: 0.2, responsibilities: 'Verify student IDs, distribute badges, and manage squad check-in queues.' },
      { role: 'Technical & Network Support', weight: 0.3, responsibilities: 'Monitor lab Wi-Fi, extension power strips, Git/repo submissions, and mentor stations.' },
      { role: 'Mentor & Jury Coordination', weight: 0.18, responsibilities: 'Track mentor round timings, escort jury panels, and compile evaluation sheets.' },
      { role: 'Hospitality & Refreshments', weight: 0.2, responsibilities: 'Manage snack checkpoints, hydration stations, and overnight rest zone logistics.' },
      { role: 'Operations & Stage Control', weight: 0.12, responsibilities: 'Coordinate opening keynote AV, countdown announcements, and closing demo transitions.' }
    ],
    budgetSplits: [
      { category: 'Participant Refreshments & Meals', share: 36, rationale: 'Sprint-duration snacks, tea/coffee, and meal boxes scaled to headcount.' },
      { category: 'Prizes, Trophies & Certificates', share: 28, rationale: 'Winner awards, track recognition, and participation certificates.' },
      { category: 'Power, Network & Technical Setup', share: 16, rationale: 'Extension strips, backup routers, cables, and AV accessories.' },
      { category: 'Printing, Badges & Wayfinding', share: 10, rationale: 'Lanyards, table numbers, stage backdrop, and directional signage.' },
      { category: 'Contingency Reserve', share: 10, rationale: 'Emergency buffer for last-minute hardware or catering adjustments.' }
    ],
    coreMilestones: [
      { offset: -21, label: 'Venue, Lab Power & Problem Tracks', details: 'Confirm hall/lab reservations, finalize track themes, and align faculty mentors.' },
      { offset: -14, label: 'Registrations & Volunteer Call', details: 'Launch student registration portal, confirm squad caps, and open volunteer shift applications.' },
      { offset: -7, label: 'Hardware, Wi-Fi & Catering Lock', details: 'Verify lab power circuits, bandwidth capacity, badge printing, and refreshment headcount.' },
      { offset: -1, label: 'Full Technical & Desk Dry Run', details: 'Test projector/mics, check-in desks, mentor room signage, and extension strip layout.' },
      { offset: 0, label: 'Event Day Execution & Final Pitches', details: 'Run check-in, inauguration, 2 mentor checkpoints, project freeze, jury pitches, and awards.' }
    ]
  },
  workshop: {
    label: 'Hands-On Technical Workshop',
    attendeePerVolunteer: 15,
    roles: [
      { role: 'Lab Readiness & Setup Crew', weight: 0.3, responsibilities: 'Pre-install required software, test lab systems, and verify projector screen clarity.' },
      { role: 'Participant Helpdesk & Mentors', weight: 0.3, responsibilities: 'Resolve participant installation/code blockers during hands-on lab exercises.' },
      { role: 'Registration & Attendance Desk', weight: 0.2, responsibilities: 'Handle participant check-in, feedback forms, and digital certificate tracking.' },
      { role: 'Speaker & Hospitality Liaison', weight: 0.2, responsibilities: 'Assist instructor with mic/slides, water, and Q&A mic circulation.' }
    ],
    budgetSplits: [
      { category: 'Workshop Kits & Learning Materials', share: 32, rationale: 'Starter handouts, component kits, or cloud/sandbox credits.' },
      { category: 'Speaker Honorarium & Hospitality', share: 25, rationale: 'Guest facilitator welcome kit, refreshments, and travel reimbursement.' },
      { category: 'Participant Refreshments', share: 23, rationale: 'Tea/snacks break for registered attendees and volunteers.' },
      { category: 'Certificates & Print Collateral', share: 10, rationale: 'Session posters, attendance sheets, and verified completion badges.' },
      { category: 'Contingency Reserve', share: 10, rationale: 'Buffer for extra cables, adapters, or spare printouts.' }
    ],
    coreMilestones: [
      { offset: -18, label: 'Curriculum & Lab Slot Confirmation', details: 'Lock lab reservation, instructor outline, and prerequisite software list.' },
      { offset: -10, label: 'Registration Launch & Prerequisite Guide', details: 'Open seats and send setup instructions to registered students.' },
      { offset: -4, label: 'Workstation Image & AV Testing', details: 'Verify sample datasets/repos run cleanly on campus lab machines.' },
      { offset: -1, label: 'Handouts & Check-In Prep', details: 'Prepare attendance roster, feedback QR, and speaker mic check.' },
      { offset: 0, label: 'Workshop Delivery & Q&A Wrap-Up', details: 'Manage check-in, live lab walkthroughs, troubleshooting, and feedback collection.' }
    ]
  },
  seminar: {
    label: 'Seminar / Keynote Session',
    attendeePerVolunteer: 22,
    roles: [
      { role: 'Auditorium & Stage Operations', weight: 0.28, responsibilities: 'Coordinate stage seating, podium mics, slide clicker, and lighting cues.' },
      { role: 'Guest & Speaker Escort', weight: 0.24, responsibilities: 'Receive speakers at campus gate, manage green room, and share run-of-show.' },
      { role: 'Audience Check-In & Ushering', weight: 0.28, responsibilities: 'Guide attendees to seating rows and prevent aisle crowding.' },
      { role: 'Media & Q&A Mic Team', weight: 0.2, responsibilities: 'Capture photos/notes and circulate handheld mics during audience Q&A.' }
    ],
    budgetSplits: [
      { category: 'Speaker Hospitality & Mementos', share: 32, rationale: 'Guest welcome, mementos, and hospitality arrangements.' },
      { category: 'AV, Stage & Backdrop Branding', share: 25, rationale: 'Standees, stage banner, and audio recording/mic support.' },
      { category: 'Refreshments', share: 23, rationale: 'Water and light refreshments for guests, faculty, and crew.' },
      { category: 'Outreach & Certificates', share: 10, rationale: 'Department notices, digital passes, and participation certificates.' },
      { category: 'Contingency Reserve', share: 10, rationale: 'Reserve for urgent print or transport adjustments.' }
    ],
    coreMilestones: [
      { offset: -20, label: 'Speaker & Auditorium Confirmation', details: 'Confirm speaker availability, session abstract, and auditorium slot.' },
      { offset: -12, label: 'Department Outreach & Registrations', details: 'Circulate registration link and poster across engineering departments.' },
      { offset: -5, label: 'Slide Deck & Run-of-Show Lock', details: 'Collect speaker slides, bio, and minute-by-minute anchoring script.' },
      { offset: -1, label: 'Stage AV & Seating Inspection', details: 'Test projector HDMI/USB-C adapters, lapel mics, and podium audio.' },
      { offset: 0, label: 'Keynote, Q&A & Felicitation', details: 'Execute guest arrival, keynote, moderated Q&A, and vote of thanks.' }
    ]
  },
  pitch: {
    label: 'Entrepreneurship & Pitch Event',
    attendeePerVolunteer: 16,
    roles: [
      { role: 'Founder Deck & Stage Tech', weight: 0.28, responsibilities: 'Pre-load pitch decks in presentation order and run pitch timer display.' },
      { role: 'Jury & Investor Relations', weight: 0.24, responsibilities: 'Distribute scoring rubrics to panelists and collect final tally sheets.' },
      { role: 'Team Check-In & Holding Area', weight: 0.24, responsibilities: 'Queue pitching teams 2 slots ahead so stage transitions stay crisp.' },
      { role: 'Outreach & Demo Booth Support', weight: 0.24, responsibilities: 'Manage audience seating, networking corner, and photography.' }
    ],
    budgetSplits: [
      { category: 'Seed Grants / Winner Prizes', share: 35, rationale: 'Top startup awards, certificates, and incubation vouchers.' },
      { category: 'Jury & Guest Hospitality', share: 25, rationale: 'Alumni/founder panel lunch, badges, and tokens of appreciation.' },
      { category: 'Stage, Timer & Pitch Collateral', share: 18, rationale: 'Banners, printed scorecards, and booth signage.' },
      { category: 'Attendee Refreshments', share: 12, rationale: 'Networking tea/snacks for founders and student audience.' },
      { category: 'Contingency Reserve', share: 10, rationale: 'Buffer for audio/timer rentals or extra booth materials.' }
    ],
    coreMilestones: [
      { offset: -21, label: 'Problem Criteria & Jury Outreach', details: 'Publish pitch rubric, team eligibility, and invite alumni/mentor panelists.' },
      { offset: -12, label: 'Pitch Deck Shortlisting', details: 'Screen registered founder decks and confirm final pitching slots.' },
      { offset: -5, label: 'Deck Pre-Load & Scoring Sheets', details: 'Collect standardized PDF/PPT decks and lock jury evaluation criteria.' },
      { offset: -1, label: 'Timer & Stage AV Rehearsal', details: 'Test countdown timer screen, clicker, and two Q&A handheld mics.' },
      { offset: 0, label: 'Live Pitches & Jury Deliberation', details: 'Run timed pitches, Q&A, jury tally, and award announcement.' }
    ]
  },
  sports: {
    label: 'Campus Sports Tournament',
    attendeePerVolunteer: 14,
    roles: [
      { role: 'Fixture & Scorekeeping Desk', weight: 0.28, responsibilities: 'Maintain match brackets, team sheets, and live round-by-round scores.' },
      { role: 'Ground / Court Marshall', weight: 0.28, responsibilities: 'Enforce match start times, court boundaries, and equipment return.' },
      { role: 'First-Aid & Hydration Station', weight: 0.24, responsibilities: 'Stock ORS, ice packs, drinking water, and coordinate campus medical support.' },
      { role: 'Player Check-In & ID Desk', weight: 0.2, responsibilities: 'Verify student IDs against squad rosters prior to each match.' }
    ],
    budgetSplits: [
      { category: 'Sports Gear, Balls & Ground Prep', share: 30, rationale: 'Match equipment, chalk/tape markings, whistles, and scoreboards.' },
      { category: 'Medals, Trophies & Certificates', share: 28, rationale: 'Winner/runner-up trophies and player certificates.' },
      { category: 'Hydration, ORS & First-Aid', share: 22, rationale: 'Water dispensers, glucose/ORS packs, and medical kit replenishment.' },
      { category: 'Referee / Official Logistics', share: 10, rationale: 'Official jerseys, clipboards, and refreshments.' },
      { category: 'Contingency Reserve', share: 10, rationale: 'Backup gear or weather-delay schedule reserve.' }
    ],
    coreMilestones: [
      { offset: -18, label: 'Ground Booking & Rulebook Release', details: 'Reserve campus courts/ground and publish match format and squad rules.' },
      { offset: -10, label: 'Team Registrations & Fixtures', details: 'Verify team entries and publish knockout/league bracket schedule.' },
      { offset: -4, label: 'Equipment, Referees & First-Aid Check', details: 'Inspect playing surface, boundary tape, scorecards, and first-aid kit.' },
      { offset: -1, label: 'Captains Briefing & Ground Marking', details: 'Confirm reporting times with team captains and mark courts.' },
      { offset: 0, label: 'Match Rounds, Finals & Presentation', details: 'Run player check-in, officiated matches, hydration checks, and trophy ceremony.' }
    ]
  },
  cultural: {
    label: 'Cultural / Club Showcase',
    attendeePerVolunteer: 14,
    roles: [
      { role: 'Backstage & Cue Management', weight: 0.28, responsibilities: 'Line up performers 2 acts ahead and coordinate audio/lighting cues.' },
      { role: 'Sound, Lighting & Media Crew', weight: 0.24, responsibilities: 'Manage track playback, mic levels, and stage photography.' },
      { role: 'Audience Entry & Crowd Flow', weight: 0.28, responsibilities: 'Check passes at entry gates and keep auditorium aisles clear.' },
      { role: 'Props, Green Room & Hospitality', weight: 0.2, responsibilities: 'Track performer props, water, and guest/judge seating.' }
    ],
    budgetSplits: [
      { category: 'Sound, Lighting & Stage Backdrop', share: 34, rationale: 'Stage lighting cues, sound mixer setup, and backdrop decor.' },
      { category: 'Performer Props & Costumes Support', share: 22, rationale: 'Shared stage props, green room supplies, and batteries.' },
      { category: 'Prizes, Certificates & Guest Mementos', share: 18, rationale: 'Judge tokens, winner mementos, and performer certificates.' },
      { category: 'Refreshments & Green Room', share: 16, rationale: 'Water and snacks for performers, judges, and backstage crew.' },
      { category: 'Contingency Reserve', share: 10, rationale: 'Buffer for emergency cable, prop, or print needs.' }
    ],
    coreMilestones: [
      { offset: -21, label: 'Auditions & Performance Lineup', details: 'Screen club entries, confirm act durations, and lock stage requirements.' },
      { offset: -12, label: 'Audio Tracks & Stage Cue Sheet', details: 'Collect standardized MP3/WAV tracks and mic requirements from all acts.' },
      { offset: -5, label: 'Technical Rehearsal & Gate Plan', details: 'Assign backstage volunteers, gate ushers, and lighting cues.' },
      { offset: -1, label: 'Full Dress & Sound Check', details: 'Run cue-to-cue audio playback test and stage transition timing.' },
      { offset: 0, label: 'Showtime, Judging & Finale', details: 'Execute green-room call times, live performances, and closing felicitation.' }
    ]
  },
  competition: {
    label: 'Inter-College Competition',
    attendeePerVolunteer: 15,
    roles: [
      { role: 'Contest Proctoring & Desk Flow', weight: 0.3, responsibilities: 'Manage round timing, seating charts, and rule compliance.' },
      { role: 'Technical / Scoring Operations', weight: 0.28, responsibilities: 'Run scoreboard/submission portal and resolve tie-break calculations.' },
      { role: 'Registration & Verification Desk', weight: 0.22, responsibilities: 'Verify college IDs and assign participant/team codes.' },
      { role: 'Hospitality & Hall Logistics', weight: 0.2, responsibilities: 'Manage water stations, certificates, and waiting area coordination.' }
    ],
    budgetSplits: [
      { category: 'Winner Prizes & Medals', share: 34, rationale: 'Cash/voucher prizes, trophies, and merit certificates.' },
      { category: 'Contest Platform & Printing', share: 24, rationale: 'Question sheets, ID badges, table numbers, and evaluation forms.' },
      { category: 'Participant Refreshments', share: 22, rationale: 'Refreshments between prelims and final rounds.' },
      { category: 'Outreach & Banners', share: 10, rationale: 'Campus posters and hall direction standees.' },
      { category: 'Contingency Reserve', share: 10, rationale: 'Reserve for tie-break prints or extra stationery.' }
    ],
    coreMilestones: [
      { offset: -20, label: 'Rules, Rounds & Judge Panel', details: 'Finalize competition format, tie-breaker rules, and faculty evaluators.' },
      { offset: -12, label: 'Registration & Sample Problem Release', details: 'Open participant registration and publish round structure.' },
      { offset: -5, label: 'Evaluation Rubric & Seating Plan', details: 'Print team IDs, test contest portal, and lock hall seating.' },
      { offset: -1, label: 'Hall & Scoreboard Dry Run', details: 'Verify timers, backup question packets, and mic setup.' },
      { offset: 0, label: 'Prelims, Finals & Results', details: 'Run verification, timed rounds, score audit, and prize distribution.' }
    ]
  },
  general: {
    label: 'Campus Club Event',
    attendeePerVolunteer: 16,
    roles: [
      { role: 'Registration & Check-In Desk', weight: 0.26, responsibilities: 'Verify registrations, mark attendance, and hand out schedules.' },
      { role: 'Venue & AV Operations', weight: 0.28, responsibilities: 'Manage hall seating, projector, microphones, and power setup.' },
      { role: 'Program & Timeline Coordination', weight: 0.24, responsibilities: 'Keep sessions on schedule and coordinate speakers/hosts.' },
      { role: 'Hospitality & Logistics', weight: 0.22, responsibilities: 'Coordinate refreshments, signage, and clean-up handover.' }
    ],
    budgetSplits: [
      { category: 'Refreshments & Hospitality', share: 32, rationale: 'Attendee and guest refreshments sized to expected turnout.' },
      { category: 'Materials, Kits & Certificates', share: 26, rationale: 'Event supplies, stationery, and participant recognition.' },
      { category: 'AV, Venue & Signage', share: 22, rationale: 'Banners, directional posters, and audio-visual accessories.' },
      { category: 'Outreach & Documentation', share: 10, rationale: 'Promotional prints and event coverage support.' },
      { category: 'Contingency Reserve', share: 10, rationale: 'Buffer for unexpected day-of operational expenses.' }
    ],
    coreMilestones: [
      { offset: -18, label: 'Venue & Core Team Alignment', details: 'Confirm venue availability, core student leads, and event scope.' },
      { offset: -10, label: 'Registration & Outreach Launch', details: 'Open student registration and assign volunteer roles.' },
      { offset: -5, label: 'Vendor, Print & AV Confirmation', details: 'Lock catering count, print collateral, and AV equipment list.' },
      { offset: -1, label: 'Pre-Event Venue Walkthrough', details: 'Verify seating, signage, check-in table, and mic check.' },
      { offset: 0, label: 'Event Execution & Wrap-Up', details: 'Run gate check-in, main program, feedback collection, and venue handover.' }
    ]
  }
}

export function generateLocalEventPlan(input, options = {}) {
  const archetypeKey = detectEventArchetype(input.event_type, input.event_objectives)
  const cfg = ARCHETYPE_CONFIG[archetypeKey] || ARCHETYPE_CONFIG.general
  const attendees = Number(input.expected_attendees) || 100
  const budgetInfo = parseBudgetText(input.available_budget)
  const variation = Number(options.variation) || 0
  const todayStr = options.todayYmd || new Date().toISOString().slice(0, 10)
  const rawDaysUntil = daysBetweenYmd(todayStr, input.event_date)
  const scaleFactor = attendees >= 300 ? 'large-scale' : (attendees >= 120 ? 'mid-scale' : 'focused')
  const compressedWindow = rawDaysUntil >= 0 && rawDaysUntil <= 10

  // Compute real calendar dates for preparation timeline
  const timeline = cfg.coreMilestones.map(m => {
    const effectiveOffset = compressedWindow && m.offset < -1
      ? Math.max(-Math.max(2, rawDaysUntil - 1), Math.round(m.offset / 3))
      : m.offset
    const targetDate = addDaysYmd(input.event_date, effectiveOffset)
    const labelSuffix = effectiveOffset === 0
      ? 'Event Day'
      : `${Math.abs(effectiveOffset)} Days Before`
    return {
      phase: `${targetDate} · ${labelSuffix}`,
      milestone: m.label,
      details: `${m.details} (Venue: ${input.venue}; target turnout: ${attendees}).`
    }
  })

  // Scale volunteer requirements dynamically with attendees & variation emphasis
  const baseCrew = Math.max(4, Math.ceil(attendees / cfg.attendeePerVolunteer))
  const totalRecommended = baseCrew + (variation % 2 === 1 ? 2 : 0)
  let allocatedCrew = 0
  const roles = cfg.roles.map((r, idx) => {
    const count = idx === cfg.roles.length - 1
      ? Math.max(1, totalRecommended - allocatedCrew)
      : Math.max(1, Math.round(totalRecommended * r.weight))
    allocatedCrew += count
    return {
      role: r.role,
      headcount: count,
      responsibilities: r.responsibilities
    }
  })

  // Dynamic task breakdown anchored to event_date and venue/budget/scale
  const taskOffsets = compressedWindow ? [-5, -4, -3, -2, -1, -1] : [-18, -14, -10, -7, -3, -1]
  const venueIsLabOrTech = /lab|auditorium|computer|innovation|hall/i.test(input.venue)
  const taskBreakdown = [
    {
      task: `Confirm written reservation and seating/power layout for ${input.venue}`,
      team: 'Operations Team',
      suggested_deadline: addDaysYmd(input.event_date, taskOffsets[0]),
      priority: 'High'
    },
    {
      task: `Publish registration & role call targeting ${attendees} expected attendees`,
      team: 'Marketing & Outreach',
      suggested_deadline: addDaysYmd(input.event_date, taskOffsets[1]),
      priority: attendees >= 200 ? 'High' : 'Medium'
    },
    {
      task: `Onboard ${totalRecommended} volunteers across ${roles.length} operational shifts`,
      team: 'Volunteer Coordinator',
      suggested_deadline: addDaysYmd(input.event_date, taskOffsets[2]),
      priority: 'High'
    },
    {
      task: budgetInfo.isFree
        ? `Confirm zero-cost campus resource and digital certificate workflow`
        : `Lock vendor quotes & refreshment count within ${input.available_budget}`,
      team: 'Finance & Hospitality',
      suggested_deadline: addDaysYmd(input.event_date, taskOffsets[3]),
      priority: budgetInfo.amount > 0 && budgetInfo.amount / attendees < 120 ? 'High' : 'Medium'
    },
    {
      task: `Print ${attendees >= 150 ? 'fast-track dual-desk' : 'check-in'} signage, badges, and wayfinding posters`,
      team: 'Design Team',
      suggested_deadline: addDaysYmd(input.event_date, taskOffsets[4]),
      priority: 'Low'
    },
    {
      task: venueIsLabOrTech
        ? `Run AV, Wi-Fi load, and backup adapter dry-run inside ${input.venue}`
        : `Complete pre-event walkthrough, mic check, and safety check at ${input.venue}`,
      team: 'Technical & AV Team',
      suggested_deadline: addDaysYmd(input.event_date, taskOffsets[5]),
      priority: 'High'
    }
  ]

  if (variation % 3 === 1) {
    taskBreakdown.push({
      task: `Prepare contingency overflow plan for >${Math.round(attendees * 1.1)} walk-ins`,
      team: 'Operations Team',
      suggested_deadline: addDaysYmd(input.event_date, taskOffsets[4]),
      priority: 'Medium'
    })
  } else if (variation % 3 === 2) {
    taskBreakdown.push({
      task: `Prepare post-event feedback QR and attendance reconciliation sheet`,
      team: 'Registration Team',
      suggested_deadline: addDaysYmd(input.event_date, taskOffsets[5]),
      priority: 'Low'
    })
  }

  // Dynamic equipment checklist scaled to attendees & archetype
  const desks = Math.max(1, Math.ceil(attendees / 100))
  const mics = attendees >= 150 ? '3 handheld + 2 lapel mics' : '2 handheld + 1 lapel mic'
  const equipmentChecklist = [
    { item: 'Check-In Desks & QR Scanners / Rosters', quantity: `${desks} stations`, category: 'Logistics', notes: `Sized for ~${attendees} attendees` },
    { item: 'Microphones & Stage Audio Pack', quantity: mics, category: 'AV & Tech', notes: `Pre-test inside ${input.venue}` },
    { item: 'Projector / LED Display + HDMI & USB-C Adapters', quantity: '1 primary + 2 spare adapters', category: 'AV & Tech', notes: 'Verify laptop aspect ratio 24h early' },
    { item: 'Participant Badges / Lanyards & Signage', quantity: `${Math.ceil(attendees * 1.1)} units (10% buffer)`, category: 'Signage & Print', notes: 'Include directional standees from main gate' },
    { item: 'First-Aid Kit & Drinking Water Dispensers', quantity: `${Math.max(1, Math.ceil(attendees / 120))} stations`, category: 'Venue & Safety', notes: 'Position near main entry and crew desk' }
  ]
  if (archetypeKey === 'hackathon' || archetypeKey === 'workshop') {
    equipmentChecklist.push({
      item: 'Surge-Protected Power Strips & Extension Reels',
      quantity: `${Math.max(6, Math.ceil(attendees / 8))} strips`,
      category: 'AV & Tech',
      notes: 'Distribute across separate wall circuits to avoid breaker trips'
    })
  }
  if (archetypeKey === 'sports') {
    equipmentChecklist.push({
      item: 'Match Equipment, Whistles & Boundary Cones',
      quantity: '2 complete sets',
      category: 'Operations',
      notes: 'Keep spare match balls and ORS hydration packs courtside'
    })
  }

  // Dynamic budget allocation
  let budgetAllocation
  if (budgetInfo.isFree) {
    budgetAllocation = [
      { category: 'Campus Venue & Lab Infrastructure', estimated_amount: formatMoney(0, budgetInfo.prefix), share_percent: 40, rationale: 'Use institutional seminar halls/labs at zero rental cost.' },
      { category: 'Digital Passes & E-Certificates', estimated_amount: formatMoney(0, budgetInfo.prefix), share_percent: 30, rationale: 'Paperless Club Desk registration and digital certificates.' },
      { category: 'Department AV & Club Gear', estimated_amount: formatMoney(0, budgetInfo.prefix), share_percent: 20, rationale: 'Borrow existing club microphones, stands, and signage.' },
      { category: 'Optional Water / Basic Stationery', estimated_amount: formatMoney(0, budgetInfo.prefix), share_percent: 10, rationale: 'Coordinate with campus facilities for water dispensers.' }
    ]
  } else {
    let running = 0
    budgetAllocation = cfg.budgetSplits.map((split, idx) => {
      const amount = idx === cfg.budgetSplits.length - 1
        ? Math.max(0, budgetInfo.amount - running)
        : Math.round((budgetInfo.amount * split.share) / 100)
      running += amount
      return {
        category: split.category,
        estimated_amount: formatMoney(amount, budgetInfo.prefix),
        share_percent: split.share,
        rationale: split.rationale
      }
    })
  }

  // Dynamic risk detection & preventive recommendations
  const potentialRisks = []
  const preventiveRecommendations = []

  if (attendees >= 180) {
    potentialRisks.push({
      risk: `High check-in queue congestion for ${attendees} attendees`,
      severity: 'High',
      impact: 'Delays opening session start and creates crowding outside entrance gates.'
    })
    preventiveRecommendations.push({
      recommendation: `Operate ${desks} parallel alphabetical/QR check-in desks starting 45 minutes early.`,
      target_risk_or_area: 'Gate Check-In Flow',
      timing: 'Event Day · T-45 mins'
    })
  } else {
    potentialRisks.push({
      risk: 'Last-minute attendance drop-off or walk-in imbalance',
      severity: 'Medium',
      impact: 'Can skew seating utilization or leave pre-ordered refreshments unused.'
    })
    preventiveRecommendations.push({
      recommendation: 'Send confirmation reminder 24 hours before event day and confirm final headcount.',
      target_risk_or_area: 'Attendance Pace',
      timing: `${addDaysYmd(input.event_date, -1)}`
    })
  }

  if (compressedWindow) {
    potentialRisks.push({
      risk: `Compressed ${Math.max(0, rawDaysUntil)}-day preparation timeline`,
      severity: 'High',
      impact: 'Limited buffer for venue approvals, print lead times, and volunteer onboarding.'
    })
    preventiveRecommendations.push({
      recommendation: 'Use digital signage/passes instead of multi-day offset printing and lock volunteers within 48 hours.',
      target_risk_or_area: 'Schedule Compression',
      timing: 'Immediately'
    })
  }

  if (!budgetInfo.isFree && budgetInfo.amount / attendees < 120) {
    potentialRisks.push({
      risk: `Tight per-attendee budget (${formatMoney(Math.round(budgetInfo.amount / attendees), budgetInfo.prefix)}/person)`,
      severity: 'High',
      impact: 'Refreshment or prize costs may overrun available budget if headcount rises.'
    })
    preventiveRecommendations.push({
      recommendation: 'Use campus-owned AV gear, digital certificates, and bulk refreshment packs to protect the 10% contingency reserve.',
      target_risk_or_area: 'Budget Control',
      timing: `${addDaysYmd(input.event_date, -7)}`
    })
  } else {
    potentialRisks.push({
      risk: 'Unplanned day-of vendor or equipment add-ons eroding reserve',
      severity: 'Low',
      impact: 'Minor overruns in printing or cables if approvals are not centralized.'
    })
    preventiveRecommendations.push({
      recommendation: 'Require Event Lead sign-off before tapping the 10% contingency reserve.',
      target_risk_or_area: 'Expense Governance',
      timing: 'Throughout Prep'
    })
  }

  potentialRisks.push({
    risk: `AV / connectivity failure inside ${input.venue}`,
    severity: archetypeKey === 'hackathon' || archetypeKey === 'workshop' ? 'High' : 'Medium',
    impact: 'Disrupts presentations, live demos, or registration check-in.'
  })
  preventiveRecommendations.push({
    recommendation: `Run an offline-capable presentation backup (USB + hotspot) and circuit load test in ${input.venue}.`,
    target_risk_or_area: 'AV & Technical Reliability',
    timing: `${addDaysYmd(input.event_date, -1)}`
  })

  potentialRisks.push({
    risk: `Volunteer shift gaps across ${totalRecommended} needed positions`,
    severity: 'Medium',
    impact: 'Overloads core organizers during peak transitions or breaks.'
  })
  preventiveRecommendations.push({
    recommendation: 'Assign 2 floaters in the volunteer roster to cover break rotations and unexpected absences.',
    target_risk_or_area: 'Volunteer Staffing',
    timing: `${addDaysYmd(input.event_date, -5)}`
  })

  // Refined objectives derived from user input
  const rawSentences = input.event_objectives
    .split(/[.;\n]+/)
    .map(s => s.trim())
    .filter(s => s.length >= 6)
  const refinedObjectives = rawSentences.length >= 2
    ? rawSentences.slice(0, 4)
    : [
        input.event_objectives,
        `Coordinate ${totalRecommended} shift-assigned volunteers to support ${attendees} attendees at ${input.venue}.`,
        budgetInfo.isFree
          ? 'Deliver full program objectives using institutional campus resources without direct cash expenditure.'
          : `Execute all operational tracks within the ${input.available_budget} budget while maintaining a 10% contingency buffer.`
      ]

  const emphasisLabels = ['Balanced Operational Plan', 'Logistics & Crowd-Flow Focus', 'Risk-First Readiness Focus']
  const modeAngle = emphasisLabels[variation % emphasisLabels.length]

  return {
    overview: {
      summary: `${input.event_name} is planned as a ${scaleFactor} ${cfg.label.toLowerCase()} for ${attendees} expected attendees at ${input.venue} on ${input.event_date}, operating within ${input.available_budget} (${modeAngle}).`,
      refined_objectives: refinedObjectives
    },
    preparation_timeline: timeline,
    task_breakdown: taskBreakdown,
    volunteer_requirements: {
      total_recommended: totalRecommended,
      roles
    },
    equipment_checklist: equipmentChecklist,
    budget_allocation: budgetAllocation,
    potential_risks: potentialRisks,
    preventive_recommendations: preventiveRecommendations
  }
}

// ---------------------------------------------------------------------------
// 2. AI Volunteer Matching (Offline Rule-Based Scoring Engine)
// ---------------------------------------------------------------------------

export const DEMO_VOLUNTEER_PROFILES = [
  {
    id: 'v-aarav',
    initials: 'AJ',
    name: 'Aarav Jain',
    dept: 'CSE · 3rd Year',
    availability: 'full_event',
    availLabel: 'Full Event / Weekend',
    skills: ['Technical', 'Node.js', 'Wi-Fi Diagnostics', 'AV & Stage', 'Git Support'],
    interests: ['Coding & AI', 'Hackathons', 'Hardware & Robotics'],
    preferredRole: 'Technical & Network Lead',
    exp: 'Coordinated judge portal and lab Wi-Fi during 2025 coding sprint.'
  },
  {
    id: 'v-daksh',
    initials: 'DP',
    name: 'Daksh Paliwal',
    dept: 'IT · 2nd Year',
    availability: 'full_event',
    availLabel: 'Full Event / Weekend',
    skills: ['Design', 'Signage Layout', 'Print Prepress', 'Marketing'],
    interests: ['Branding & Media', 'Cultural & Showcase', 'Hackathons'],
    preferredRole: 'Design & Stage Collateral',
    exp: 'Designed orientation wayfinding banners, stage backdrops, and participant badges.'
  },
  {
    id: 'v-riya',
    initials: 'RS',
    name: 'Riya Sharma',
    dept: 'CSE · 4th Year',
    availability: 'full_event',
    availLabel: 'Full Event / Weekend',
    skills: ['Operations', 'Management', 'Crowd Control', 'Logistics'],
    interests: ['Event Logistics', 'Hackathons', 'Seminars & Summits'],
    preferredRole: 'Operations & Gate Lead',
    exp: 'Managed check-in queues and volunteer rosters for 400+ attendees at annual summit.'
  },
  {
    id: 'v-ananya',
    initials: 'AV',
    name: 'Ananya Verma',
    dept: 'ECE · 3rd Year',
    availability: 'weekdays',
    availLabel: 'Weekdays + Afternoon',
    skills: ['Marketing', 'Design', 'Copywriting', 'Photography', 'Public Speaking'],
    interests: ['Branding & Media', 'Seminars & Summits', 'Entrepreneurship'],
    preferredRole: 'Marketing & Anchoring',
    exp: 'Led multi-club promotional campaign across 4 engineering blocks.'
  },
  {
    id: 'v-meera',
    initials: 'MP',
    name: 'Meera Patel',
    dept: 'CSBS · 2nd Year',
    availability: 'morning',
    availLabel: 'Morning / Half-Day Shifts',
    skills: ['Hospitality', 'Management', 'Guest Relations', 'Inventory Logs'],
    interests: ['Guest Relations', 'Seminars & Summits', 'Workshops'],
    preferredRole: 'Hospitality & Speaker Desk',
    exp: 'Handled speaker check-in and kit distribution at Robotics Workshop.'
  },
  {
    id: 'v-kabir',
    initials: 'KJ',
    name: 'Kabir Joshi',
    dept: 'ME · 3rd Year',
    availability: 'full_event',
    availLabel: 'Full Event / Weekend',
    skills: ['Logistics', 'First Aid', 'Operations', 'Crowd Control'],
    interests: ['Sports & Outdoor', 'Event Logistics', 'Hardware & Robotics'],
    preferredRole: 'Venue & Safety Marshall',
    exp: 'Coordinated court schedules, hydration stations, and safety kits for inter-college sports.'
  },
  {
    id: 'v-sneha',
    initials: 'ST',
    name: 'Sneha Tiwari',
    dept: 'CSE · 2nd Year',
    availability: 'weekdays',
    availLabel: 'Weekdays + Lab Hours',
    skills: ['Technical', 'Python / AI', 'Lab Setup', 'Documentation'],
    interests: ['Coding & AI', 'Workshops', 'Hackathons'],
    preferredRole: 'Workshop Lab Mentor',
    exp: 'Assisted 80 first-year students with Python & Git installation during bootcamp.'
  },
  {
    id: 'v-devansh',
    initials: 'DM',
    name: 'Devansh Mehta',
    dept: 'IT · 3rd Year',
    availability: 'morning',
    availLabel: 'Morning / Half-Day Shifts',
    skills: ['AV & Stage', 'Photography', 'Technical', 'Marketing'],
    interests: ['Branding & Media', 'Cultural & Showcase', 'Entrepreneurship'],
    preferredRole: 'AV & Media Coverage',
    exp: 'Operated stage audio mixer and live camera feed for E-Cell pitch day.'
  }
]

export function matchVolunteers(requirements = {}, candidates = DEMO_VOLUNTEER_PROFILES) {
  const requiredSkills = Array.isArray(requirements.required_skills)
    ? requirements.required_skills.map(s => String(s).trim().toLowerCase()).filter(Boolean)
    : []
  const requiredAvail = String(requirements.availability || 'any').trim().toLowerCase()
  const focusInterest = String(requirements.focus_interest || '').trim().toLowerCase()
  const eventType = String(requirements.event_type || '').trim().toLowerCase()

  const scored = candidates.map(c => {
    const cSkillsLower = c.skills.map(s => s.toLowerCase())
    const cInterestsLower = c.interests.map(i => i.toLowerCase())

    // 1. Skill score (0 - 50)
    const matchedSkills = []
    if (requiredSkills.length) {
      for (const req of requiredSkills) {
        const hit = c.skills.find(s => s.toLowerCase().includes(req) || req.includes(s.toLowerCase()))
        if (hit) matchedSkills.push(hit)
      }
    }
    const skillRatio = requiredSkills.length ? (matchedSkills.length / requiredSkills.length) : 0.72
    const skillScore = Math.round(skillRatio * 50)

    // 2. Interest & event type alignment (0 - 25)
    let interestScore = 10
    const interestMatches = []
    if (focusInterest) {
      const exactFocus = cInterestsLower.find(i => i.includes(focusInterest) || focusInterest.includes(i))
      if (exactFocus) {
        interestScore += 10
        interestMatches.push(exactFocus)
      }
    } else {
      interestScore += 6
    }
    if (eventType) {
      const typeWord = eventType.split(/\s+/)[0]
      const typeHit = cInterestsLower.find(i => i.includes(typeWord) || c.preferredRole.toLowerCase().includes(typeWord) || c.exp.toLowerCase().includes(typeWord))
      if (typeHit) interestScore += 5
    } else {
      interestScore += 4
    }
    interestScore = Math.min(25, interestScore)

    // 3. Availability compatibility (0 - 25)
    let availScore = 18
    let availReason = 'flexible shift fit'
    if (requiredAvail === 'any') {
      availScore = c.availability === 'full_event' ? 25 : 20
      availReason = c.availability === 'full_event' ? 'full-event availability' : c.availLabel.toLowerCase()
    } else if (c.availability === 'full_event') {
      availScore = 25
      availReason = 'full-event availability covers required window'
    } else if (c.availability === requiredAvail) {
      availScore = 23
      availReason = `exact match (${c.availLabel})`
    } else {
      availScore = 8
      availReason = `partial availability (${c.availLabel})`
    }

    const totalScore = Math.max(15, Math.min(99, skillScore + interestScore + availScore))
    const skillExplain = requiredSkills.length
      ? (matchedSkills.length
          ? `Matched ${matchedSkills.length}/${requiredSkills.length} required skills (${matchedSkills.join(', ')})`
          : `No direct match for [${requiredSkills.join(', ')}]; transferable ${c.skills[0]} background`)
      : `Core strengths in ${c.skills.slice(0, 2).join(' & ')}`
    const interestExplain = interestMatches.length ? `aligned with ${focusInterest}` : `experienced in ${c.interests[0]}`

    return {
      ...c,
      score: totalScore,
      matchedSkills,
      breakdown: { skills: skillScore, interests: interestScore, availability: availScore },
      explanation: `${skillExplain}; ${interestExplain}; ${availReason}.`
    }
  })

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  return scored
}

// ---------------------------------------------------------------------------
// 3. AI Event Risk Predictor (Deterministic Rule-Based Telemetry Engine)
// ---------------------------------------------------------------------------

export function predictEventRisks(params = {}) {
  const eventType = String(params.event_type || 'Hackathon').trim()
  const attendees = Math.max(1, Number(params.expected_attendees) || 150)
  const venueCapacity = Math.max(1, Number(params.venue_capacity) || 200)
  const venueType = String(params.venue_type || 'Auditorium').trim()
  const daysUntil = Math.max(0, Number(params.days_until_event ?? 14))
  const availableBudget = Math.max(0, Number(params.available_budget ?? 40000))
  const requiredBudget = Math.max(0, Number(params.required_budget ?? 45000))
  const confirmedVolunteers = Math.max(0, Number(params.confirmed_volunteers ?? 14))
  const targetVolunteers = Math.max(1, Number(params.target_volunteers ?? 20))
  const resourceStatus = String(params.resource_status || 'Tentative').trim().toLowerCase()

  const risks = []
  let penalty = 0

  // 1. Attendance & Venue Capacity Rules
  const capRatio = attendees / venueCapacity
  if (attendees > venueCapacity) {
    const overflow = attendees - venueCapacity
    penalty += 26
    risks.push({
      category: 'Attendance & Venue',
      title: `Attendance exceeds venue capacity by ${overflow} seats`,
      severity: 'High',
      explanation: `${attendees} expected attendees cannot fit inside ${venueType} (${venueCapacity} capacity), risking overcrowding and safety blocks.`,
      mitigation: `Cap registration at ${venueCapacity}, enable a waitlist, or book an adjacent overflow seminar room.`
    })
  } else if (capRatio >= 0.9) {
    penalty += 12
    risks.push({
      category: 'Attendance & Venue',
      title: `Near-maximum venue utilization (${Math.round(capRatio * 100)}%)`,
      severity: 'Medium',
      explanation: `${attendees} of ${venueCapacity} seats projected in ${venueType}; walk-ins could cause standing congestion.`,
      mitigation: 'Enforce QR pre-registration at gates and reserve 5% buffer seating.'
    })
  } else if (capRatio < 0.35 && attendees < 60) {
    penalty += 6
    risks.push({
      category: 'Attendance',
      title: `Low projected turnout (${Math.round(capRatio * 100)}% of ${venueType})`,
      severity: 'Low',
      explanation: `Only ${attendees} expected attendees in a ${venueCapacity}-seat venue may make the hall feel sparse.`,
      mitigation: 'Push department announcements 72 hours out or shift to a tighter seminar room.'
    })
  }

  // 2. Budget Rules
  if (availableBudget < requiredBudget) {
    const shortfall = requiredBudget - availableBudget
    const shortfallPct = requiredBudget > 0 ? Math.round((shortfall / requiredBudget) * 100) : 0
    const isSevere = shortfallPct >= 25
    penalty += isSevere ? 24 : 14
    risks.push({
      category: 'Budget',
      title: `Budget deficit of ₹${shortfall.toLocaleString('en-IN')} (${shortfallPct}% short)`,
      severity: isSevere ? 'High' : 'Medium',
      explanation: `Available budget (₹${availableBudget.toLocaleString('en-IN')}) is below estimated requirement (₹${requiredBudget.toLocaleString('en-IN')}).`,
      mitigation: 'Cut non-essential printouts, switch to digital certificates, or secure club/sponsor co-funding before vendor lock.'
    })
  } else if (requiredBudget > 0 && (availableBudget - requiredBudget) < requiredBudget * 0.08) {
    penalty += 6
    risks.push({
      category: 'Budget',
      title: 'Minimal contingency reserve (<8%)',
      severity: 'Low',
      explanation: `Only ₹${(availableBudget - requiredBudget).toLocaleString('en-IN')} remains unallocated above baseline costs.`,
      mitigation: 'Hold catering quantities until registration closes so surplus covers emergency AV or print costs.'
    })
  }

  // 3. Volunteer Staffing Rules
  const staffRatio = confirmedVolunteers / targetVolunteers
  const attendeePerVol = attendees / Math.max(1, confirmedVolunteers)
  if (staffRatio < 0.65 || confirmedVolunteers === 0) {
    penalty += 22
    risks.push({
      category: 'Volunteers',
      title: `Critical volunteer shortage (${confirmedVolunteers} / ${targetVolunteers} confirmed)`,
      severity: 'High',
      explanation: `Only ${Math.round(staffRatio * 100)}% of target volunteers are confirmed (${Math.round(attendeePerVol)} attendees per volunteer).`,
      mitigation: 'Open an urgent volunteer call for 2nd/3rd year students and consolidate non-critical desks.'
    })
  } else if (staffRatio < 0.9 || attendeePerVol > 22) {
    penalty += 11
    risks.push({
      category: 'Volunteers',
      title: `Moderate staffing gap (${confirmedVolunteers} / ${targetVolunteers} confirmed)`,
      severity: 'Medium',
      explanation: `${targetVolunteers - confirmedVolunteers} volunteer slots remain open, risking fatigue during peak check-in windows.`,
      mitigation: 'Pre-assign shift backups and cross-train registration volunteers for Q&A/ushering duties.'
    })
  }

  // 4. Resource & Venue Confirmation Rules
  if (resourceStatus === 'not booked') {
    penalty += daysUntil <= 10 ? 25 : 16
    risks.push({
      category: 'Resources & Venue',
      title: `${venueType} and AV resources not yet booked`,
      severity: 'High',
      explanation: `With ${daysUntil} days remaining, unconfirmed venue and AV gear risk schedule conflicts or missing adapters.`,
      mitigation: 'Submit Campus Resource Booking request today and confirm backup mic/projector availability.'
    })
  } else if (resourceStatus === 'tentative') {
    penalty += daysUntil <= 7 ? 18 : 10
    risks.push({
      category: 'Resources & Venue',
      title: `Resource & AV confirmation still tentative (${daysUntil} days left)`,
      severity: daysUntil <= 7 ? 'High' : 'Medium',
      explanation: 'Tentative holds can be bumped by academic classes or institutional events.',
      mitigation: 'Obtain written facilities sign-off and run a 24-hour pre-event AV walkthrough.'
    })
  }

  // 5. Timeline & Environment-Specific Rules
  if (daysUntil <= 4) {
    penalty += 16
    risks.push({
      category: 'Schedule',
      title: `Urgent execution window (${daysUntil} day${daysUntil === 1 ? '' : 's'} remaining)`,
      severity: 'High',
      impact: 'Very little margin for vendor or approval delays.',
      explanation: `Only ${daysUntil} day${daysUntil === 1 ? '' : 's'} left before ${eventType}; print and procurement delays are likely.`,
      mitigation: 'Freeze scope immediately, switch to digital passes/posters, and hold daily 15-minute crew standups.'
    })
  }

  if (/open ground/i.test(venueType)) {
    penalty += 8
    risks.push({
      category: 'Venue Environment',
      title: 'Outdoor weather & generator dependency',
      severity: 'Medium',
      explanation: 'Open Ground setups are exposed to heat, wind, or sudden rain plus long power cable runs.',
      mitigation: 'Pre-identify an indoor auditorium fallback and arrange weatherproof canopy covers for AV mixers.'
    })
  } else if (/hackathon/i.test(eventType) || /computer labs/i.test(venueType)) {
    penalty += 6
    risks.push({
      category: 'Technical Infrastructure',
      title: 'High Wi-Fi & multi-socket circuit load',
      severity: 'Medium',
      explanation: `${attendees} participants plugging in laptops inside ${venueType} can trip circuits or saturate access points.`,
      mitigation: 'Test peak Wi-Fi load beforehand and distribute surge strips across independent wall circuits.'
    })
  }

  if (!risks.length) {
    risks.push({
      category: 'Readiness',
      title: 'No major operational blockers detected',
      severity: 'Low',
      explanation: `Attendance (${attendees}/${venueCapacity}), budget, staffing (${confirmedVolunteers}/${targetVolunteers}), and resources look well balanced.`,
      mitigation: 'Proceed with standard 24-hour dry run and day-of volunteer briefing.'
    })
  }

  const riskIndex = Math.max(5, Math.min(96, penalty))
  const readinessScore = Math.max(8, Math.min(98, 100 - riskIndex))
  const highCount = risks.filter(r => r.severity === 'High').length
  const medCount = risks.filter(r => r.severity === 'Medium').length
  const overallLevel = highCount >= 2 || readinessScore < 55
    ? 'High Risk'
    : (highCount === 1 || medCount >= 2 || readinessScore < 80 ? 'Moderate Risk' : 'Low Risk')

  return {
    readinessScore,
    riskIndex,
    overallLevel,
    metrics: {
      staffingPct: Math.min(100, Math.round((confirmedVolunteers / targetVolunteers) * 100)),
      capacityPct: Math.min(100, Math.round((attendees / venueCapacity) * 100)),
      budgetPct: requiredBudget > 0 ? Math.min(100, Math.round((availableBudget / requiredBudget) * 100)) : 100,
      highCount,
      medCount
    },
    risks
  }
}

// ---------------------------------------------------------------------------
// 4. Meeting-to-Execution (Local Rule-Based Parser & Extractor)
// ---------------------------------------------------------------------------

const DEPT_RULES = [
  { dept: 'Technical', re: /\b(lab|wi-?fi|router|projector|av|mic|code|repo|judging|portal|software|hardware|ethernet)\b/i },
  { dept: 'Design', re: /\b(poster|banner|standee|slide|slides|badge|lanyard|design|backdrop|typography|flyer)\b/i },
  { dept: 'Operations', re: /\b(hall|room|auditorium|seat|seats|booking|facilities|accessibility|gate|volunteer|shift|security)\b/i },
  { dept: 'Registration', re: /\b(registration|register|form|check-?in|attendee|roster|qr)\b/i },
  { dept: 'Hospitality', re: /\b(catering|snack|meal|lunch|water|refreshment|speaker|guest|escort|hospitality)\b/i },
  { dept: 'Marketing', re: /\b(outreach|publish|circulate|notice|announce|social|promo|department)\b/i }
]

const MONTH_MAP = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
}

function inferDepartment(text) {
  for (const rule of DEPT_RULES) {
    if (rule.re.test(text)) return rule.dept
  }
  return 'General'
}

function extractDeadline(sentence, referenceDate) {
  const isoMatch = sentence.match(/\b(\d{4}-\d{2}-\d{2})\b/)
  if (isoMatch) return isoMatch[1]

  const monthDayMatch = sentence.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/i)
  if (monthDayMatch) return `${monthDayMatch[1]} ${monthDayMatch[2]}`

  const dayMonthMatch = sentence.match(/\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i)
  if (dayMonthMatch) return `${dayMonthMatch[1]} ${dayMonthMatch[2]}`

  const weekdayMatch = sentence.match(/\b(?:by|on|before|until)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:at\s+)?(\d{1,2}:\d{2}))?/i)
  if (weekdayMatch) {
    return weekdayMatch[2] ? `${weekdayMatch[1]} · ${weekdayMatch[2]}` : weekdayMatch[1]
  }

  const relDaysMatch = sentence.match(/\b(\d+)\s+days?\s+(?:before|prior|ahead)\b/i)
  if (relDaysMatch && referenceDate) {
    return addDaysYmd(referenceDate, -Number(relDaysMatch[1]))
  }

  if (/\btomorrow\b/i.test(sentence) && referenceDate) return addDaysYmd(referenceDate, 1)
  if (/\btoday\b/i.test(sentence) && referenceDate) return referenceDate
  if (/\bnext week\b/i.test(sentence)) return referenceDate ? addDaysYmd(referenceDate, 7) : 'Next Week'
  if (/no deadline/i.test(sentence)) return 'Deadline TBD (Unassigned)'
  return 'Suggested: Before Next Sync'
}

function extractOwner(sentence) {
  if (/\bnobody\b|\bno one\b|\bunassigned\b/i.test(sentence)) {
    return 'Unassigned (Needs Owner)'
  }
  const belongsMatch = sentence.match(/\bbelongs to\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/)
  if (belongsMatch) return belongsMatch[1]

  const colonMatch = sentence.match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?(?:\s+Team|\s+Lead)?)\s*:\s*/)
  if (colonMatch) return colonMatch[1]

  const verbMatch = sentence.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:will|can|should|needs to|is drafting|is handling|sent|to|must)\b/)
  if (verbMatch && !['The', 'We', 'Our', 'Team', 'Nobody', 'Someone', 'This', 'That'].includes(verbMatch[1])) {
    return verbMatch[1]
  }

  const teamMatch = sentence.match(/\b(Technical Team|Design Team|Operations Team|Operations Lead|Marketing Team|Hospitality Team|Facilities Office)\b/i)
  if (teamMatch) return teamMatch[1]

  return 'Organizing Team'
}

function inferPriority(sentence) {
  if (/\b(urgent|asap|critical|immediately|nobody|confirm|booking|tentatively|safety|accessibility|av|wi-?fi|speaker)\b/i.test(sentence)) {
    return 'High'
  }
  if (/\b(optional|if possible|later|nice to have|standee|secondary)\b/i.test(sentence)) {
    return 'Low'
  }
  return 'Medium'
}

export function parseMeetingNotes(notesText, referenceDate = '') {
  const raw = String(notesText || '').trim()
  if (!raw) {
    return { decisions: [], blockers: [], actions: [], summary: 'No meeting notes provided.' }
  }

  const lines = raw
    .split(/\r?\n/)
    .map(l => l.replace(/^#+\s*/, '').replace(/^[-*•]\s*/, '').replace(/^\d+[.)]\s*/, '').trim())
    .filter(Boolean)

  const sentences = []
  for (const line of lines) {
    const parts = line.split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    for (const p of parts) {
      const clean = p.trim().replace(/[.;]+$/, '')
      if (clean.length >= 8) sentences.push(clean)
    }
  }

  const decisions = []
  const blockers = []
  const actions = []
  let idx = 1

  for (const s of sentences) {
    const isBlocker = /\b(nobody|pending|tentatively|hasn't|haven't|still needs|no deadline|depending|might need|missing|blocked|not confirmed|until)\b/i.test(s)
    const isDecision = /\b(agreed|confirmed|standardized|approved|locked|decided|finalized|retained)\b/i.test(s) && !/\bnot confirmed|still needs|tentatively\b/i.test(s)
    const isAction = /\b(will|can|need|needs|should|must|drafting|check|confirm|ask|send|publish|design|verify|prepare|circulate|finalize|belongs to|volunteered|arrange)\b/i.test(s)
      || /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s*:/.test(s)

    if (isDecision) decisions.push(s)
    if (isBlocker) blockers.push(s)

    if (isAction || isBlocker) {
      const cleanedTitle = s.replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s*:\s*/, '').trim()
      actions.push({
        id: `act-${idx++}`,
        item: cleanedTitle,
        owner: extractOwner(s),
        dept: inferDepartment(s),
        deadline: extractDeadline(s, referenceDate),
        priority: inferPriority(s),
        done: false
      })
    }
  }

  const uniqueDecisions = [...new Set(decisions)].slice(0, 5)
  const uniqueBlockers = [...new Set(blockers)].slice(0, 5)
  const summary = `Extracted ${actions.length} action item${actions.length === 1 ? '' : 's'}, ${uniqueDecisions.length} decision${uniqueDecisions.length === 1 ? '' : 's'}, and ${uniqueBlockers.length} open risk/blocker${uniqueBlockers.length === 1 ? '' : 's'} using local text parsing.`

  return {
    decisions: uniqueDecisions,
    blockers: uniqueBlockers,
    actions,
    summary
  }
}

// ---------------------------------------------------------------------------
// 5. Budget & Expense Intelligence (Deterministic Allocation & Overrun Engine)
// ---------------------------------------------------------------------------

const BUDGET_COLOR_PALETTE = ['#111214', '#1d4ed8', '#25272b', '#5a6069', '#d9480f']

const BUDGET_CATEGORY_WEIGHTS = {
  Hackathon: [
    { dept: 'Technical & Power', share: 28, note: 'Wi-Fi backup, power strips, judging portal & AV cables' },
    { dept: 'Hospitality & Catering', share: 32, note: 'Overnight snacks, hydration & faculty guest meals' },
    { dept: 'Prizes & Certificates', share: 22, note: 'Winner awards, track prizes & participant certificates' },
    { dept: 'Marketing & Print', share: 10, note: 'Standees, badges, lanyards & table numbers' },
    { dept: 'Contingency Reserve', share: 8, note: 'Day-of hardware or catering buffer' }
  ],
  'Technical Workshop': [
    { dept: 'Workshop Kits & Materials', share: 30, note: 'Handouts, lab datasets & component kits' },
    { dept: 'Speaker & Hospitality', share: 26, note: 'Facilitator welcome, travel & refreshments' },
    { dept: 'Technical & AV', share: 22, note: 'Lab system setup, projector & audio support' },
    { dept: 'Certificates & Print', share: 12, note: 'Posters, attendance sheets & certificates' },
    { dept: 'Contingency Reserve', share: 10, note: 'Adapters, spare cables & print buffer' }
  ],
  'Seminar / Conference': [
    { dept: 'Guest & Hospitality', share: 34, note: 'Keynote hospitality, mementos & green room' },
    { dept: 'AV & Stage Production', share: 26, note: 'Podium mics, stage backdrop & recording setup' },
    { dept: 'Refreshments', share: 20, note: 'Tea/snacks for attendees and faculty' },
    { dept: 'Marketing & Certificates', share: 10, note: 'Department banners, digital passes & certificates' },
    { dept: 'Contingency Reserve', share: 10, note: 'Urgent logistics buffer' }
  ],
  'Cultural Showcase': [
    { dept: 'Stage, Sound & Lighting', share: 36, note: 'Line-array audio mixer, stage lights & backdrop' },
    { dept: 'Props & Green Room', share: 22, note: 'Shared props, performer refreshments & kits' },
    { dept: 'Prizes & Judge Mementos', share: 18, note: 'Trophies, certificates & judge tokens' },
    { dept: 'Marketing & Crowd Gates', share: 14, note: 'Event passes, posters & gate barriers' },
    { dept: 'Contingency Reserve', share: 10, note: 'Last-minute audio/prop reserve' }
  ],
  'Sports Tournament': [
    { dept: 'Ground & Sports Gear', share: 32, note: 'Match equipment, court markings & scoreboards' },
    { dept: 'Trophies & Medals', share: 28, note: 'Winner/runner-up awards & certificates' },
    { dept: 'Hydration & First-Aid', share: 22, note: 'Drinking water, ORS & medical kits' },
    { dept: 'Referees & Logistics', share: 10, note: 'Officiating supplies & match sheets' },
    { dept: 'Contingency Reserve', share: 8, note: 'Spare gear or weather schedule buffer' }
  ]
}

export function generateBudgetAllocations(totalBudget, eventCategory = 'Hackathon', spendRatio = 0.72) {
  const budget = Math.max(0, Math.round(Number(totalBudget) || 0))
  const template = BUDGET_CATEGORY_WEIGHTS[eventCategory] || BUDGET_CATEGORY_WEIGHTS.Hackathon
  let runningAllocated = 0
  return template.map((item, idx) => {
    const allocated = idx === template.length - 1
      ? Math.max(0, budget - runningAllocated)
      : Math.round((budget * item.share) / 100)
    runningAllocated += allocated
    const factor = Math.max(0, spendRatio + (idx === 1 ? 0.12 : (idx === template.length - 1 ? -0.45 : 0)))
    const spent = Math.round(allocated * factor)
    return {
      dept: item.dept,
      allocated,
      spent,
      color: BUDGET_COLOR_PALETTE[idx % BUDGET_COLOR_PALETTE.length],
      note: item.note
    }
  })
}

export function analyzeBudget(config = {}) {
  const totalBudget = Math.max(0, Math.round(Number(config.total_budget) || 0))
  const attendees = Math.max(1, Math.round(Number(config.expected_attendees) || 1))
  const categories = Array.isArray(config.categories) ? config.categories : []

  const normalized = categories.map((c, idx) => {
    const allocated = Math.max(0, Math.round(Number(c.allocated) || 0))
    const spent = Math.max(0, Math.round(Number(c.spent) || 0))
    const utilPct = allocated > 0 ? Math.round((spent / allocated) * 100) : (spent > 0 ? 100 : 0)
    const variance = allocated - spent
    return {
      dept: String(c.dept || `Category ${idx + 1}`).trim(),
      allocated,
      spent,
      utilPct,
      variance,
      overspent: spent > allocated,
      highBurn: spent <= allocated && utilPct >= 85 && allocated > 0,
      color: c.color || BUDGET_COLOR_PALETTE[idx % BUDGET_COLOR_PALETTE.length],
      note: String(c.note || '').trim()
    }
  })

  const totalAllocated = normalized.reduce((s, c) => s + c.allocated, 0)
  const totalSpent = normalized.reduce((s, c) => s + c.spent, 0)
  const remaining = totalBudget - totalSpent
  const allocationDiff = totalAllocated - totalBudget
  const overallUtilPct = totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : (totalSpent > 0 ? 100 : 0)
  const costPerAttendee = Math.round(totalSpent / attendees)
  const overspentCategories = normalized.filter(c => c.overspent)
  const totalOverspent = totalSpent > totalBudget || allocationDiff > 0 || overspentCategories.length > 0

  const alerts = []
  const recommendations = []

  if (totalSpent > totalBudget) {
    const over = totalSpent - totalBudget
    alerts.push({
      severity: 'High',
      title: `Total expenditure exceeds event budget by ₹${over.toLocaleString('en-IN')}`,
      detail: `Spent ₹${totalSpent.toLocaleString('en-IN')} against ₹${totalBudget.toLocaleString('en-IN')} total cap.`
    })
    recommendations.push(`Freeze discretionary spending immediately and recover ₹${over.toLocaleString('en-IN')} from reserve or sponsorship top-up.`)
  }
  if (allocationDiff > 0) {
    alerts.push({
      severity: 'Medium',
      title: `Category allocations exceed total event budget by ₹${allocationDiff.toLocaleString('en-IN')}`,
      detail: `Allocated ₹${totalAllocated.toLocaleString('en-IN')} across teams vs ₹${totalBudget.toLocaleString('en-IN')} available.`
    })
    recommendations.push(`Rebalance category caps downward by ₹${allocationDiff.toLocaleString('en-IN')} so allocations stay inside total event funds.`)
  }
  for (const cat of overspentCategories) {
    const overAmt = cat.spent - cat.allocated
    alerts.push({
      severity: 'High',
      title: `${cat.dept} overspent by ₹${overAmt.toLocaleString('en-IN')} (${cat.utilPct}% utilized)`,
      detail: `Spent ₹${cat.spent.toLocaleString('en-IN')} vs ₹${cat.allocated.toLocaleString('en-IN')} allocated.`
    })
    recommendations.push(`Reallocate ₹${overAmt.toLocaleString('en-IN')} from under-utilized categories or reduce ${cat.dept} unit quantities.`)
  }
  for (const cat of normalized.filter(c => c.highBurn)) {
    alerts.push({
      severity: 'Medium',
      title: `${cat.dept} approaching budget limit (${cat.utilPct}% utilized)`,
      detail: `Only ₹${cat.variance.toLocaleString('en-IN')} remaining in this category.`
    })
  }

  if (!recommendations.length) {
    recommendations.push('Budget is within limits. Lock vendor quantities 72 hours before event day to preserve remaining reserve.')
  }
  if (totalBudget > 0 && costPerAttendee > 350) {
    recommendations.push(`Per-attendee spend is ₹${costPerAttendee.toLocaleString('en-IN')}; batch print/kit orders or use digital passes to trim unit costs.`)
  } else if (totalBudget > 0 && remaining > totalBudget * 0.25) {
    recommendations.push(`₹${remaining.toLocaleString('en-IN')} remains unspent (${100 - overallUtilPct}%); consider reinforcing backup AV gear or winner prizes.`)
  }

  return {
    totalBudget,
    totalAllocated,
    totalSpent,
    remaining,
    overallUtilPct,
    costPerAttendee,
    totalOverspent,
    categories: normalized,
    alerts,
    recommendations
  }
}
