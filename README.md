# Internet Echo #160

> **One shared sentence. Everyone. One word at a time.**

A fully working, **localhost-only** social experiment. Registered members mutate one shared
English sentence with a single Replace, Insert, or Delete operation per edit. Every accepted
change is atomic, rate-limited, broadcast live, and preserved forever in a public revision
timeline.

![Internet Echo live sentence](docs/evidence/home-dark.png)

**Status:** Local MVP complete — built, tested, and running at
`http://localhost:8787`. No public deployment, tunneling, paid services, or external data
collection.

---

## Quick start

Requirements: **Node.js 24+** (uses the built-in `node:sqlite` module) and npm 11+.
Verified on Windows with Node `v24.17.0` / npm `11.13.0`.

```bash
# 1. Install dependencies
npm install

# 2. Configure the local admin (first run only)
cp .env.example .env
# edit ADMIN_USERNAME / ADMIN_PASSWORD, then start.
# A ready-to-run .env with a generated password already exists in this workspace.

# 3. Development (Vite UI + API with hot reload)
npm run dev
#    UI:  http://127.0.0.1:5173
#    API: http://127.0.0.1:8787

# 4. Production-style local run (built UI served by the API)
npm run build
npm start
#    App: http://localhost:8787
```

The server refuses to start on a non-loopback host. There are no deployment scripts.

### Local credentials

Create your own `.env` from `.env.example`. It defines the seeded admin account:

- **Username:** `echo_admin`
- **Password:** stored in `.env` (`ADMIN_PASSWORD`), choose your own value.

The smoke script (`npm run smoke`) also registers a local demo member with member
privileges only; its credentials are defined in `scripts/live-smoke.mjs` and exist only in your
own local database.

The demo season and its revisions are real database rows, not mock content. To start from an
empty database, stop the server and run `npm run db:reset`; the next start reseeds the admin
from `.env`.

### Admin setup

On first boot, if no admin exists, the server creates one from `ADMIN_USERNAME` and
`ADMIN_PASSWORD`. If either is missing it refuses to start rather than creating a default
account. Set `ADMIN_FORCE_PASSWORD_CHANGE=true` to force a password rotation on first login
(the UI blocks admin tools until it is done). Passwords are stored only as scrypt hashes.

### Open the first season

Log in as the admin → **Admin → Seasons**, enter a starting sentence (1–50 words, A–Z only),
choose a duration, and open the season. Members can then edit. When the season expires it
closes automatically, is archived read-only, and only an admin can open the next one.

---

## What is implemented

### The Echo

- One active shared sentence, 1–50 words, ASCII letters only, single spaces, uppercase canon.
- Exactly one operation per edit: **Replace**, **Insert** (with before/after anchor
  selection), or **Delete**.
- Index-based targeting, including repeated words.
- Server-side validation of words, positions, sentence length, no-ops, blocked words, and
  season state.
- Per-user **300-second cooldown** (default), enforced inside the same transaction as the
  edit and configurable by an admin at runtime.
- **Optimistic concurrency**: clients submit the version they saw; the first valid commit wins.
  Stale edits receive `409` plus the latest sentence, and the UI preserves the draft with an
  actionable conflict panel ("SIGNAL COLLISION").
- **Immutable revision history**: author, timestamp, operation, position, before/after words,
  full sentence snapshots, version, optional audit note.

### Accounts and access

- Username + password registration and login; members edit and report; guests read.
- scrypt password hashing with per-user salts.
- Opaque server-side sessions in an HttpOnly, SameSite=Lax cookie; logout revokes.
- Login failure rate limiting; generic invalid-credential responses.
- Suspended accounts can read but cannot edit or report; banned accounts cannot log in and
  lose active sessions. Suspensions expire lazily.
- Admin accounts cannot be banned or suspended, and the last admin cannot be demoted.

### Seasons and archive

- Admin-defined starting sentence and duration (1 minute – 30 days; the API also accepts an
  end timestamp).
- Exactly one active season, enforced by a SQLite partial unique index.
- Expiry closes the season automatically (10-second ticker + lazy check on state requests),
  and the same check runs on startup after a restart.
- Closed seasons are immutable archives with final sentence, metadata, and full history.
- No automatic restart; opening the next season is a deliberate admin action.

### Real-time

- WebSocket endpoint `/ws` with a full-state `hello` snapshot, live `echo.updated` broadcasts,
  season events, settings changes, and admin-only report notifications.
- Clients reconnect with exponential backoff and resynchronize from the snapshot.
- Multi-client interaction is covered by integration and browser tests.

### Moderation and admin

- Server-side blocked-word filter, admin-editable, case-insensitive.
- Members can report any revision with a reason; admins review, resolve, or dismiss.
- Temporary suspension, permanent ban, and lift, with session revocation and audit records.
- Admin direct edits and revert-to-version create **new audited revisions**; history is never
  deleted or rewritten.
- Admin console: overview, users, reports, seasons, audit log, cooldown/filter configuration.
- Durable audit log for every privileged action, including season auto-closes and
  configuration changes.

### Frontend

- Immersive full-screen hacker/cyberpunk art direction: Matrix code rain (canvas), perspective
  cyberpunk grid, scanlines, terminal typography, HUD details, and glitch/typing accents.
- **Dark** (near-black + neon green) and **light** (white + deep green) themes, persisted.
- **Full / Balanced / Reduced / Off** motion presets, persisted, respecting
  `prefers-reduced-motion` on first visit. Rain pauses on hidden tabs.
- Floating terminal editor on desktop; bottom-sheet dialog on mobile.
- Functional Home, Login, Register, History, Archive, Season record, Settings, and full Admin
  console. Responsive from 360 px; keyboard-operable controls, focus styles, and Escape /
  Ctrl+Enter support in the editor.
- No external fonts, images, CDNs, analytics, or network calls.

---

## Local ports

| Service | URL |
| --- | --- |
| Vite dev server | `http://127.0.0.1:5173` |
| API + WebSocket | `http://127.0.0.1:8787` |
| Production-style local app | `http://localhost:8787` |

## Commands

| Command | Purpose |
| --- | --- |
| `npm install` | Install workspace dependencies |
| `npm run dev` | Run API + Vite together |
| `npm run build` | Typecheck and build client + server |
| `npm start` | Serve the built app and API on `:8787` |
| `npm run typecheck` | TypeScript checks for both workspaces |
| `npm test` | All unit + integration tests (69) |
| `npm run test:unit` | Unit tests |
| `npm run test:integration` | HTTP/WebSocket/SQLite integration tests |
| `npm run smoke` | Live API smoke flow (server must be running) |
| `npm run qa:flow` | Headless Chrome UI interaction flow (16 checks) |
| `npm run qa:ui` | Screenshot + layout sweep into `docs/evidence/` |
| `npm run db:reset` | Delete the local database (stop the server first) |

## Verification evidence (from the original development run)

| Check | Result | Evidence |
| --- | --- | --- |
| TypeScript (client + server) | **PASS** | `npm run typecheck` |
| Production build | **PASS** | `npm run build` |
| Unit + integration tests | **69/69 PASS** (8 files) | [docs/TEST-REPORT.md](docs/TEST-REPORT.md) |
| Live API smoke | **12/12 PASS** initial seed; **6/6 PASS** idempotent re-run | [docs/TEST-REPORT.md](docs/TEST-REPORT.md) |
| Browser UI interaction flow | **17/17 PASS**, 0 console errors | `npm run qa:flow` |
| Screenshot/layout sweep | **16 pages**, 0 overflow, 0 console errors, **0 external requests** | `npm run qa:ui` |
| Dependency audit | **0 vulnerabilities** (production + dev) | `npm audit` |
| Development workflow | **PASS** | Vite `:5173`, API `:8787`, `/api` proxy, WebSocket via proxy |
| Restart persistence + expiry on boot | **PASS** | integration tests |
| Accessibility / visual manual checklist | **PASS with notes** | [docs/QA-CHECKLIST.md](docs/QA-CHECKLIST.md) |

Screenshots: [home dark](docs/evidence/home-dark.png) · [home light](docs/evidence/home-light.png) · [mobile](docs/evidence/home-mobile-dark.png) · [terminal editor](docs/evidence/editor-desktop-dark.png) · [history](docs/evidence/history-dark.png) · [season record](docs/evidence/season-record-dark.png).

## Architecture

```
client/  React 18 + TypeScript + Vite, hand-written CSS, canvas effects
server/  Node 24 + TypeScript, Express, ws, node:sqlite, scrypt sessions
data/    SQLite database (git-ignored)
docs/    requirements, PRD, architecture, tests, QA, evidence
scripts/ live smoke, headless UI flow, screenshot sweep, DB reset
```

SQLite runs in WAL mode with foreign keys. Edits use `BEGIN IMMEDIATE` so validation, cooldown,
compare-and-swap, the revision insert, state update, and audit write are one atomic unit.
There is no ORM and no UI framework.

Full design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Security and privacy

- Loopback-only bind; no deployment artifacts.
- All authorization and validation on the server; the client is never trusted.
- Parameterized SQL only; no dynamic SQL with user input.
- Referrer policy, frame denial, CSP, and same-origin checks on mutations.
- No telemetry, no third-party assets, no email addresses, no IP or analytics storage.
- The local session cookie is not `Secure` because the MVP runs over plain HTTP on loopback.
- No password recovery: without email, a lost password means a lost account.

## Known limitations

- Single process, single SQLite file, single instance — intentionally local.
- No HTTPS/TLS, email, OAuth, password reset, 2FA, avatars, or multiple sentences.
- Demo data is seeded; use `npm run db:reset` for a clean experiment.
- Automated accessibility checks are limited to keyboard flows, focus behavior, and manual
  visual review; this is not a formal WCAG certification.
- Browser reconnect is implemented with exponential backoff; backend snapshot resync is tested,
  while a full server-kill/restart in the same browser tab is a manual QA note.

## Documentation

| Document | Purpose |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | Product requirements and acceptance criteria |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design, schema, API/WS contracts |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | Requirement traceability and interpretations |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Decision log (as built) |
| [docs/TEST-PLAN.md](docs/TEST-PLAN.md) | Test matrix by area |
| [docs/TEST-REPORT.md](docs/TEST-REPORT.md) | Actual commands, results, evidence |
| [docs/QA-CHECKLIST.md](docs/QA-CHECKLIST.md) | Manual QA checklist and signoff |
| [docs/PHASE-0-GATE.md](docs/PHASE-0-GATE.md) | Phase 0 historical audit trail |

## Hard constraints upheld

No public deployment, tunneling, paid service, external API, telemetry, or unapproved scope
increase. The application only listens on loopback and stores everything in local SQLite.

## License

Released under the [MIT License](LICENSE). The repository contains source code only: no database files, deployment configuration or environment secrets. The screenshots in `docs/evidence/` are captures of the app running locally.
