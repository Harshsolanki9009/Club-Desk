# Club Desk — College Event & Volunteer Operations Platform

> Centralized event discovery, volunteer management, operational coordination, and AI-assisted planning built for **Acropolis Institute of Technology & Research (AITR)**.

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Problem Statement](#problem-statement)
3. [Key Features](#key-features)
4. [Technology Stack](#technology-stack)
5. [Architecture Overview](#architecture-overview)
6. [Screenshots](#screenshots)
7. [Installation & Setup](#installation--setup)
8. [Environment Variables](#environment-variables)
9. [Running Locally](#running-locally)
10. [Project Structure](#project-structure)
11. [Security Notes](#security-notes)
12. [Future Scope](#future-scope)
13. [Author & Contributing](#author--contributing)

---

## Project Overview

**Club Desk** is a zero-dependency full-stack web application built on Node.js (`node:http`, `node:sqlite`) and vanilla HTML/CSS/JavaScript. It streamlines the complete lifecycle of college club events—from public discovery and student registration to volunteer onboarding, shift assignment, task verification, issue resolution, administrative oversight, and server-side Gemini AI advisory assistance.

The interface follows a **Swiss International / Swiss Modernist** design system (charcoal, graphite, ivory, cobalt, and signal orange) paired with institutional Acropolis branding and responsive desktop/mobile layouts.

---

## Problem Statement

Student clubs commonly coordinate hackathons, workshops, and seminars across fragmented group chats, spreadsheets, and ad-hoc forms. As event dates approach:

- Students struggle to discover upcoming campus events, deadlines, and available seats in one place.
- Event leads lose visibility into which planning tasks are blocked, awaiting review, or overdue.
- Volunteer applications, shift allocations, and day-of coordination issues get buried without an audit trail or role boundaries.
- Club organizers lack clear role separation between visitors, students, event organizers, and platform administrators.

Club Desk solves this by unifying public event discovery, strict registration-gated volunteering, task and issue workflows, RBAC governance, and advisory AI guidance in one local-first platform.

---

## Key Features

### Implemented Full-Stack Features (SQLite-Backed)

- **Public Event Portal & Discovery (`public/app.js`, `src/planner.mjs`)**
  - Unauthenticated browsing of published events (`GET /api/public/events`, `GET /api/public/events/:id`); draft and archived events remain hidden from public routes.
  - Search, category filtering, date-window filters, live capacity/available-seat calculations, featured/trending sections, and event detail views.
- **Role-Based Authentication & Student Self-Signup (`src/auth.mjs`)**
  - Public student account registration (`POST /api/register`) always enforces `system_role = 'student'` server-side with duplicate email protection and an 8–128 character password policy.
  - Session login/logout (`POST /api/login`, `POST /api/logout`, `GET /api/session`) with active-account enforcement.
- **Event Registration & Student Workspace (`src/planner.mjs`, `src/volunteers.mjs`)**
  - Capacity-enforced registration and cancellation (`POST /api/events/:id/register`, `DELETE /api/events/:id/register`) guarded against overbooking and passed deadlines.
  - Interactive **Student Calendar** (month/week toggle, registered vs. non-registered event indicators, date filtering).
  - Student dashboard, registration history, task tracking, and live operational notifications feed.
- **Volunteer Management & Operations (`src/volunteers.mjs`)**
  - Enforces the backend rule that a student must be registered for an event before applying as a volunteer (`POST /api/events/:id/volunteer-applications`).
  - Organizer review workflow (approve/reject with decision notes), manual addition of registered students, configurable role slots and target counts, shift assignments, and volunteer removal tracking.
  - Volunteer-specific task creation and status tracking (`open`, `in_progress`, `completed`, `blocked`).
  - Issue reporting and organizer resolution workflow (`open`, `under_review`, `resolved`, priorities `low` to `urgent`) with student-scoped privacy.
- **Organizer Workspace & Readiness (`src/planner.mjs`)**
  - Draft/published/archived event creation and editing, general event planning tasks (`open`, `blocked`, `submitted`, `approved`), readiness percentage progress, team directory, and activity logs.
- **Admin Console (`src/admin.mjs`, `scripts/create-admin.mjs`)**
  - Platform-wide metrics overview, user search/filtering, account activation/deactivation (with protection preventing deactivation of the last active admin), global role toggling, per-event organizer permission grants/revocations, and all-event oversight.
- **Ask AI Planning Assistant (`src/ai.mjs`)**
  - Authenticated `POST /api/ai/ask` endpoint calling the Google Gemini REST API strictly on the backend using `GEMINI_API_KEY`.
  - Scopes event context to the caller's role (organizers/admins receive operational metrics; students receive only their own permitted registration/volunteer/task/issue context), includes advisory-only disclaimers, XML-delimiter prompt-injection hardening, and an in-memory 10-request / 5-minute per-user sliding-window rate limiter.

### Integrated Campus Tools (Frontend-Only Sample Interfaces)

The **Campus Tools** menu (`#preview-shell` in `public/app.js`) presents 10 role-scoped sample interfaces powered by static client-side data for UX walkthroughs and evaluation. **These modules do not execute backend API calls, database writes, camera scans, financial transactions, or live AI requests:**

| Category | Module | Role Visibility |
| --- | --- | --- |
| **AI Intelligence** | AI Event Autopilot | Organizer, Admin |
| **AI Intelligence** | AI Volunteer Matching | Organizer, Admin |
| **AI Intelligence** | Meeting-to-Execution | Organizer, Admin |
| **AI Intelligence** | Event Risk Predictor | Organizer, Admin |
| **Event Operations** | Smart QR Attendance | Student, Organizer, Admin |
| **Event Operations** | Campus Resource Booking | Organizer, Admin |
| **Event Operations** | Club Collaboration Network | Student, Organizer, Admin |
| **Student Experience** | Digital Achievement Passport | Student, Admin |
| **Student Experience** | Campus Opportunity Engine | Student, Admin |
| **Club Management** | Budget & Expense Intelligence | Organizer, Admin |

*(Additional placeholder UI controls—such as CSV export buttons and notification email preferences—are visibly disabled/labeled as non-operational.)*

---

## Technology Stack

- **Runtime:** Node.js `>= 22.13.0` (built with `node:http`, `node:sqlite`, `node:crypto`)
- **Database:** Embedded SQLite via Node's native `node:sqlite` (`DatabaseSync`)
- **Frontend:** Vanilla HTML5, CSS3 (Swiss International grid system), and ES Modules (`public/app.js`)
- **AI Integration:** Google Gemini REST API (`generativelanguage.googleapis.com/v1beta`) via native server-side `fetch()`
- **External Dependencies:** Zero runtime npm dependencies (`package.json` has no `dependencies` or `devDependencies`)

---

## Architecture Overview

```
Browser (Vanilla HTML / CSS / ES Modules)
  ├── Public & Student Views (#portal)
  ├── Organizer Workspace (#workspace)
  ├── Admin Console (#admin)
  └── Campus Tools UI Modules (#preview-shell, static frontend data)
         │
         │ HTTP + JSON + HttpOnly Session Cookie
         ▼
Node.js HTTP Server (src/server.mjs, 0.0.0.0:PORT)
  ├── Static Asset Serving (/, /app.js, /style.css, /assets/*) with CSP Headers
  ├── Auth & RBAC Guardrails (src/auth.mjs)
  ├── Events, Tasks & Readiness Engine (src/planner.mjs)
  ├── Volunteers, Shifts & Issue Tracker (src/volunteers.mjs)
  ├── Admin Governance (src/admin.mjs)
  └── Gemini Assistant Proxy & Rate Limiter (src/ai.mjs) ──▶ Google Gemini API
         │
         ▼
SQLite Database (src/store.mjs → data/club.sqlite, WAL/PRAGMA foreign_keys = ON)
```

- **Authorization boundary:** UI hides restricted controls by role, while every protected `/api/*` endpoint enforces authentication, active account status, system role (`student`, `organizer`, `admin`), and event-scoped ownership/assignments on the server.
- **Database initialization:** On first launch, `src/store.mjs` initializes tables, executes safe idempotent column migrations, and loads starter fixture records from `fixtures/club.json`.

---

## Screenshots

Screenshots are maintained outside the repository database workflow under `docs/screenshots/` (not bundled in starter source). See [docs/SCREENSHOT_CHECKLIST.md](docs/SCREENSHOT_CHECKLIST.md) for the complete screen capture guide before publishing screenshots to GitHub.

Recommended showcase captures once added to `docs/screenshots/`:

| View | Target Path |
| --- | --- |
| Public Event Discovery Portal | `docs/screenshots/01-public-portal-desktop.png` |
| Event Detail & Registration State | `docs/screenshots/02-event-detail-registration.png` |
| Student Event Calendar | `docs/screenshots/03-student-calendar.png` |
| Organizer Task Board & Volunteers | `docs/screenshots/04-organizer-workspace.png` |
| Ask AI Planning Assistant | `docs/screenshots/05-ask-ai-dialog.png` |
| Admin Console Overview | `docs/screenshots/06-admin-console.png` |
| Campus Tools (Autopilot / Budget / Passport) | `docs/screenshots/07-campus-tools-desktop.png` |
| Responsive Mobile Layout (`390x844`) | `docs/screenshots/08-mobile-responsive.png` |

---

## Installation & Setup

### Prerequisites

- **Node.js `22.13.0` or newer** (required for `node:sqlite` `DatabaseSync` and ES modules; verified with Node `26.15.0`).
- **Git** (optional, for cloning).

### Setup Steps

1. **Clone the repository:**
   ```bash
   git clone <your-repository-url>
   cd Synapse_Kit1-main
   ```

2. **Verify Node.js version compatibility:**
   ```bash
   npm run check
   ```
   *(On Windows PowerShell, use `npm.cmd run check` if execution policy restricts `npm`.)*

3. **Optional — Seed demonstration campus events:**
   ```bash
   npm run seed:demo
   ```
   *(Creates an automatic `.bak` snapshot when a file-backed SQLite database already exists, and inserts missing demo events tagged `is_demo = 1` without touching existing records. Remove them later with `npm run cleanup:demo`.)*

4. **Optional — Create an Administrator account:**
   No default admin credentials are hardcoded. Provision an admin interactively or via environment variables:
   ```bash
   npm run create-admin
   ```
   Or non-interactively using placeholders:
   ```bash
   ADMIN_NAME="Campus Admin" ADMIN_EMAIL="admin@example.edu" ADMIN_PASSWORD="replace-with-strong-password" npm run create-admin
   ```

---

## Environment Variables

Configure environment variables in your shell or process manager before starting the server (do **not** commit `.env` files):

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `3000` | HTTP port on `0.0.0.0` (automatically provided by platforms such as Render) |
| `GEMINI_API_KEY` | For Ask AI only | *(unset)* | Server-side Google Gemini API key; if omitted, `/api/ai/ask` returns HTTP `503` without crashing the server |
| `GEMINI_MODEL` | No | `gemini-3.1-flash-lite` | Gemini model identifier passed to `:generateContent` |
| `CLUB_DB` | No | `data/club.sqlite` | SQLite file path (or `:memory:` for ephemeral/test runs) |
| `CLUB_FIXTURE` | No | `fixtures/club.json` | Alternate JSON fixture file for initial seeding |
| `ADMIN_NAME` | No | *(prompted)* | Used by `scripts/create-admin.mjs` when run non-interactively |
| `ADMIN_EMAIL` | No | *(prompted)* | Used by `scripts/create-admin.mjs` when run non-interactively |
| `ADMIN_PASSWORD` | No | *(prompted)* | Minimum 8 characters; used by `scripts/create-admin.mjs` when run non-interactively |

Example PowerShell setup using placeholders:

```powershell
$env:PORT = "3000"
$env:GEMINI_API_KEY = "your-gemini-api-key-here"
$env:GEMINI_MODEL = "gemini-3.1-flash-lite"
```

---

## Running Locally

Start the application server:

```bash
npm start
```

Open **`http://127.0.0.1:3000/`** (or `http://localhost:3000/`) in your browser.

### Render Deployment Notes

Club Desk is compatible with Render Web Services without external dependencies:

- **Host & Port Binding:** `src/server.mjs` binds to `0.0.0.0` and listens on `Number(process.env.PORT || 3000)`.
- **Node Runtime:** Render must use **Node.js `22.13.0` or newer** (`package.json` `engines.node >= 22.13.0`).
- **Build Command:** `npm run check` (verifies Node runtime version; zero third-party packages required).
- **Start Command:** `npm start`
- **Environment Variables:** Configure `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`) in Render Environment settings if using **Ask AI**.
- **SQLite Persistence:** Without an attached Render Persistent Disk, container restarts reset ephemeral local files. Mount a persistent disk and point `CLUB_DB` (for example `/var/data/club.sqlite`) to retain accounts, events, registrations, and volunteer records across deploys.
- **Starter Demo Accounts:** Remove or disable starter development accounts and quick-login buttons (`#demo-accounts`) before opening a public deployment.

### Additional Maintenance Scripts

| Command | Purpose |
| --- | --- |
| `npm run check` | Checks that Node.js meets `>= 22.13.0` |
| `npm run smoke:ai` | Sends one minimal server-side Gemini test request when `GEMINI_API_KEY` is set (reports `BLOCKED` safely if unset) |
| `npm run seed:demo` | Idempotently inserts 8 labeled sample campus events |
| `npm run cleanup:demo` | Removes only `is_demo = 1` demo events and their child records |
| `npm run create-admin` | Creates an admin account securely using scrypt password hashing |

---

## Project Structure

```text
Synapse_Kit1-main/
├── public/
│   ├── assets/                 # Official AITR logos/campus images & event photography
│   ├── index.html              # Multi-surface UI shell (Portal, Login, Workspace, Admin, Campus Tools)
│   ├── style.css               # Swiss International design tokens & responsive grid styles
│   └── app.js                  # Frontend state, API client, views, and Campus Tools sample modules
├── src/
│   ├── server.mjs              # Native HTTP server, CSP headers, Origin check, and /api/* router
│   ├── store.mjs               # node:sqlite connection, schema initialization, migrations, fixture loader
│   ├── auth.mjs                # scrypt password hashing, sessions, RBAC helpers, auth rate limiting
│   ├── planner.mjs             # Public events, event CRUD, registrations, capacity checks, planning tasks
│   ├── volunteers.mjs          # Volunteer applications, approvals, shifts, volunteer tasks, issue tracking
│   ├── admin.mjs               # Admin metrics, user governance, organizer scoping, event oversight
│   ├── ai.mjs                  # Server-side Gemini REST client, prompt hardening, AI rate limiting
│   └── check.cjs               # Node.js minimum version verification script
├── scripts/
│   ├── create-admin.mjs        # CLI utility to provision an admin user
│   ├── seed-demo-events.mjs    # Idempotent demo event seeder (with pre-seed DB backup)
│   ├── cleanup-demo-events.mjs # Safe demo event cleanup utility
│   └── gemini-smoke.mjs        # Standalone Gemini connectivity check
├── fixtures/
│   ├── club.json               # Starter event, member, task, and activity seed fixture
│   └── meeting-notes.md        # Sample club meeting notes reference
├── docs/
│   └── SCREENSHOT_CHECKLIST.md # Guide for capturing portfolio screenshots cleanly
├── ASSET_SOURCES.md            # Attribution for local institutional and photography assets
├── DEVLOG.md                   # Development log notes
├── IDEAS.md                    # Exploratory feature notes
├── PS.md                       # Original Club Desk problem statement
├── START-HERE.md               # Quick starter reference
├── package.json                # Project metadata and npm scripts (zero dependencies)
└── .gitignore                  # Excludes data/*.sqlite*, backups, .env*, logs, scratch/, OS files
```

*(Note: `data/` is created at runtime to store `club.sqlite` locally and is excluded from version control via `.gitignore`.)*

---

## Security Notes

- **Password Storage:** Passwords use `crypto.scryptSync` with 16-byte random per-user salts and `crypto.timingSafeEqual` comparison (`src/auth.mjs`).
- **Session Cookies:** Session tokens are randomly generated (32 bytes), SHA-256 hashed before storage in SQLite `sessions`, and sent via `HttpOnly; SameSite=Strict; Path=/` cookies.
- **API Key Isolation:** `GEMINI_API_KEY` is read strictly on the backend (`src/ai.mjs`) and never exposed to `public/` assets, HTML, or API responses.
- **Prompt & XSS Protection:** Untrusted event/user content sent to Gemini is XML-delimiter escaped (`escapeXmlDelimiters`), AI responses are advisory-only without SQL or state mutation capability, and frontend DOM rendering uses `textContent` and `createElementNS` rather than `innerHTML`.
- **CSRF / Origin & CSP:** State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) verify matching `Origin`/`Host` headers when present; HTML responses emit strict `Content-Security-Policy` (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`) and `X-Content-Type-Options: nosniff` headers.
- **Rate Limiting:** Auth endpoints (`signIn`, `registerStudent`) and `/api/ai/ask` use in-memory sliding-window rate limiters (note: in-memory counters reset on server restart).
- **Development Demo Accounts:** For local walkthroughs, `src/auth.mjs` initializes starter fixture accounts with a shared development password and the login view renders demo quick-fill buttons (`#demo-accounts`). Remove or replace starter demo passwords and quick-login UI before exposing an instance on a public network.
- **Version Control Hygiene:** `.gitignore` ignores `.env*`, `data/*.sqlite*`, `*.db`, `*.bak`, `*.backup`, `scratch/`, and `logs/`. Always review `git status` before staging files.

---

## Future Scope

Backend persistence and APIs can incrementally replace the static frontend **Campus Tools** interfaces in future iterations:

- **AI Automation Endpoints:** Persist AI Event Autopilot blueprints, Meeting-to-Execution task extractions, Volunteer Matching scores, and Event Risk telemetry against live SQLite data.
- **Smart QR Check-In:** Cryptographically signed event passes, live camera QR scanning, and persistent gate attendance logs.
- **Campus Resource Reservations:** Conflict-checked venue/equipment booking workflows with faculty approval routing.
- **Certificates & Passports:** Verifiable digital participation/volunteer certificates linked to completed event check-ins.
- **Financial & Notification Services:** Server-backed event budget/expense tracking and configurable email digest notifications.

---

## Author & Contributing

Developed for **Acropolis Institute of Technology & Research (AITR)** to modernize campus club and event operations.

### Contributing

1. Fork the repository and create a topic branch from `main`.
2. Ensure `npm run check` and `node --check` pass on modified JavaScript files.
3. Never commit `.env` files, API keys, `data/*.sqlite*` files, backups, or private user records.
4. Clearly distinguish live backend workflows from frontend-only sample interfaces in pull requests.
