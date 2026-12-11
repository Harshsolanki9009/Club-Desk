# Screenshot Checklist — Club Desk

Use this checklist to capture clean, privacy-safe screenshots for [README.md](../README.md) before publishing to GitHub.

Save screenshots under `docs/screenshots/` using synthetic or demo-only event data—never capture real personal emails, passwords, API keys, or private account records.

## Recommended Capture Environment

- **Temporary Isolated Database:** Point `CLUB_DB` to a disposable copy rather than your working `data/club.sqlite` file so accounts, registrations, and sessions captured in screenshots remain clean and reproducible.
- **Demo Event Data:** Run `npm run seed:demo` on the isolated database so flagship demo listings (`AcroTech Hackathon 2027`, `AI Innovation Summit`, etc.) populate cleanly.
- **Viewports:** Capture desktop views at **`1366x860`** (or `1440x900`) and mobile views at **`390x844`**.

---

## 1. Public Portal & Student Experience

- [ ] **`docs/screenshots/01-public-portal-desktop.png`** (`1366x860`)
  - Public homepage logged out showing the Acropolis header logo, hero banner, **Browse Events** primary CTA, live stat counters, and event discovery cards.
- [ ] **`docs/screenshots/02-event-detail-registration.png`** (`1366x860`)
  - Single event detail view displaying cover image, venue/deadline/seat availability metadata, category pill, and registration button state.
- [ ] **`docs/screenshots/03-student-calendar.png`** (`1366x860`)
  - Signed-in Student **Calendar** showing monthly grid, registered vs. non-registered event indicators, and selected-date detail sidebar.
- [ ] **`docs/screenshots/03b-student-volunteering.png`** (`1366x860`)
  - Student **Volunteering** tab showing eligible registered events, application status, assigned roles/shifts, tasks, and issue reporting button.

## 2. Organizer & Admin Operations

- [ ] **`docs/screenshots/04-organizer-workspace.png`** (`1366x860`)
  - Signed-in Organizer **Workspace** showing left sidebar navigation, readiness metrics, task board, or **Volunteers & Shifts** management panel.
- [ ] **`docs/screenshots/05-ask-ai-dialog.png`** (`1366x860`)
  - **Ask AI** dialog open over an event showing the question prompt, advisory badge/model label, and structured Gemini response *(if `GEMINI_API_KEY` is configured)*.
- [ ] **`docs/screenshots/06-admin-console.png`** (`1366x860`)
  - Signed-in **Admin Console** Overview or Event Oversight panel *(ensure no real user emails are exposed if capturing shared environments)*.

## 3. Integrated Campus Tools (Sample Interfaces)

- [ ] **`docs/screenshots/07-campus-tools-desktop.png`** (`1366x860`)
  - At least two representative views from **Campus Tools**:
    - `AI Event Autopilot` (configuration panel + 3-column organizing department blueprint)
    - `Budget & Expense Intelligence` or `Event Risk Predictor` (INR dual bars / readiness gauge)
    - `Digital Achievement Passport` or `Campus Opportunity Engine` (Student view)

## 4. Responsive Mobile Layouts (`390x844`)

- [ ] **`docs/screenshots/08-mobile-responsive.png`** (`390x844`)
  - Public portal homepage with mobile stack layout and zero horizontal overflow.
- [ ] **`docs/screenshots/08b-mobile-campus-tools.png`** (`390x844`)
  - Header **`Campus Tools ▾`** dropdown open or single-column mobile card stack (e.g., `Digital Achievement Passport` / `AI Event Autopilot`).

---

## Pre-Commit Safety Checklist

- [ ] No real student/admin emails or phone numbers appear in captured images.
- [ ] No `GEMINI_API_KEY`, session cookies, browser DevTools network headers, or `.env` contents are visible.
- [ ] Only curated PNG/JPG screenshots are added inside `docs/screenshots/`; `data/*.sqlite*` and `.bak` files remain ignored by `.gitignore`.
