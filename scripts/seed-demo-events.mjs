import { copyFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { db, transaction } from '../src/store.mjs'

export const DEMO_EVENTS = [
  {
    id: 'demo-acrotech-hackathon',
    title: 'AcroTech Hackathon 2027',
    goal: 'DEMO EVENT: 24-hour inter-departmental software and hardware sprint building campus and civic solutions.',
    day: '2027-01-16',
    status: 'published',
    category: 'Hackathons',
    venue: 'Acropolis Main Auditorium',
    start_time: '09:00',
    end_time: '18:00',
    capacity: 150,
    registration_deadline: '2027-01-12',
    volunteer_target: 18,
    cover_image: '/assets/event-hackathon.jpg'
  },
  {
    id: 'demo-ai-summit',
    title: 'AI Innovation Summit',
    goal: 'DEMO EVENT: Faculty keynotes, applied ML demos, and student panel on generative AI workflows.',
    day: '2027-01-28',
    status: 'published',
    category: 'Seminars',
    venue: 'Seminar Hall A, Acropolis',
    start_time: '10:00',
    end_time: '16:30',
    capacity: 200,
    registration_deadline: '2027-01-25',
    volunteer_target: 12,
    cover_image: '/assets/event-conference.jpg'
  },
  {
    id: 'demo-web-bootcamp',
    title: 'Web Development Bootcamp',
    goal: 'DEMO EVENT: Hands-on full-stack workshop covering modern HTML, CSS grid systems, and Node.js APIs.',
    day: '2027-02-05',
    status: 'published',
    category: 'Workshops',
    venue: 'CS Lab 1, Acropolis',
    start_time: '13:30',
    end_time: '17:30',
    capacity: 60,
    registration_deadline: '2027-02-02',
    volunteer_target: 6,
    cover_image: '/assets/event-bootcamp.jpg'
  },
  {
    id: 'demo-robotics-iot',
    title: 'Robotics & IoT Workshop',
    goal: 'DEMO EVENT: Build autonomous sensor rigs using microcontrollers, telemetry, and live circuit testing.',
    day: '2027-02-14',
    status: 'published',
    category: 'Workshops',
    venue: 'Robotics & Embedded Lab',
    start_time: '10:30',
    end_time: '16:00',
    capacity: 45,
    registration_deadline: '2027-02-10',
    volunteer_target: 8,
    cover_image: '/assets/event-robotics.jpg'
  },
  {
    id: 'demo-startup-pitch',
    title: 'Startup Pitch Challenge',
    goal: 'DEMO EVENT: Student founders pitch prototypes and campus ventures to alumni mentors and jury.',
    day: '2027-02-22',
    status: 'published',
    category: 'Entrepreneurship',
    venue: 'E-Cell Auditorium, Acropolis',
    start_time: '11:00',
    end_time: '16:00',
    capacity: 90,
    registration_deadline: '2027-02-18',
    volunteer_target: 10,
    cover_image: '/assets/campus-orientation.jpg'
  },
  {
    id: 'demo-cyber-awareness',
    title: 'Cyber Security Awareness Session',
    goal: 'DEMO EVENT: Practical digital hygiene, API hardening, and CTF walkthrough for engineering students.',
    day: '2027-03-03',
    status: 'published',
    category: 'Webinars',
    venue: 'Seminar Hall B & Campus Stream',
    start_time: '14:00',
    end_time: '16:30',
    capacity: 180,
    registration_deadline: '2027-03-01',
    volunteer_target: 6,
    cover_image: '/assets/event-coding.jpg'
  },
  {
    id: 'demo-uiux-comp',
    title: 'UI/UX Design Competition',
    goal: 'DEMO EVENT: Rapid Swiss-grid product design sprint solving real student campus workflows.',
    day: '2027-03-12',
    status: 'published',
    category: 'Competitions',
    venue: 'Design Studio, Acropolis',
    start_time: '09:30',
    end_time: '15:30',
    capacity: 75,
    registration_deadline: '2027-03-08',
    volunteer_target: 8,
    cover_image: '/assets/campus-activity.jpg'
  },
  {
    id: 'demo-tech-fest',
    title: 'Inter-College Tech Fest',
    goal: 'DEMO EVENT: Flagship annual technical festival featuring coding contests, hardware showcases, and cultural evening.',
    day: '2027-03-24',
    status: 'published',
    category: 'Technical Events',
    venue: 'Acropolis Central Campus',
    start_time: '09:00',
    end_time: '20:00',
    capacity: 350,
    registration_deadline: '2027-03-20',
    volunteer_target: 30,
    cover_image: '/assets/campus-hero.jpg'
  }
]

function backupDatabaseIfFile() {
  const dbPath = process.env.CLUB_DB || fileURLToPath(new URL('../data/club.sqlite', import.meta.url))
  if (dbPath === ':memory:' || !existsSync(dbPath)) return null
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = `${dbPath}.demo-seed-${stamp}.bak`
  copyFileSync(dbPath, backupPath)
  return backupPath
}

const backup = backupDatabaseIfFile()
if (backup) console.log(`Backup created: ${backup}`)

const organizers = db.prepare("SELECT id FROM people WHERE system_role = 'organizer'").all()
const checkStmt = db.prepare('SELECT 1 FROM events WHERE id = ?')
const insertEvent = db.prepare(`
  INSERT INTO events (
    id, title, goal, day, status, category, venue, start_time, end_time,
    capacity, registration_deadline, created_at, organizer_id, volunteer_target, cover_image, is_demo
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
`)
const insertOrg = db.prepare(
  'INSERT OR IGNORE INTO event_organizers (event_id, person_id, role_label, assigned_at) VALUES (?, ?, ?, ?)'
)

let inserted = 0
let skipped = 0
const now = new Date().toISOString()

transaction(() => {
  for (const ev of DEMO_EVENTS) {
    if (checkStmt.get(ev.id)) {
      skipped++
      continue
    }
    insertEvent.run(
      ev.id, ev.title, ev.goal, ev.day, ev.status, ev.category, ev.venue,
      ev.start_time, ev.end_time, ev.capacity, ev.registration_deadline,
      now, organizers[0]?.id || null, ev.volunteer_target, ev.cover_image
    )
    for (const org of organizers) {
      insertOrg.run(ev.id, org.id, 'Event Organizer', now)
    }
    inserted++
  }
})

console.log(`Demo seed complete: ${inserted} inserted, ${skipped} already present (existing real records untouched).`)
