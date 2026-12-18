# Architecture — Internet Echo #160

Status: **as-built design for the delivered local MVP.** This document is the contract the
implementation was built against; §12 records confirmed details and deltas. Verification
evidence is in [TEST-REPORT.md](TEST-REPORT.md).

---

## 1. System overview

```
┌──────────────────────────── Browser (React + Vite) ────────────────────────────┐
│  Immersive Echo UI · floating terminal editor · timeline · admin console        │
│  Theme/motion prefs (localStorage) · auth context · live state (REST + WS)      │
└───────────────▲──────────────────────────────────────────────▲─────────────────┘
                │ fetch (JSON, cookie)                          │ WebSocket /ws
                │                                               │
┌───────────────┴───────────────────────────────────────────────┴─────────────────┐
│                        Node.js 24 · Express · ws                                │
│  routes → auth middleware → validation → services → repositories               │
│  echo service: CAS transaction, cooldown, history, broadcasts                   │
│  season ticker: close expired seasons · audit log · in-memory rate limits       │
└───────────────────────────────▲─────────────────────────────────────────────────┘
                                │ synchronous SQL
┌───────────────────────────────┴─────────────────────────────────────────────────┐
│                      SQLite (node:sqlite, WAL, foreign keys)                    │
│  users · sessions · seasons · echo_state · revisions · reports                  │
│  moderation_actions · audit_log · settings · meta                               │
└─────────────────────────────────────────────────────────────────────────────────┘
```

Single process, single database file, loopback only. The server is the sole writer.

## 2. Repository layout

```
160InternetEcho/
├─ package.json                 # npm workspaces + scripts
├─ agenda.md · README.md
├─ .env / .env.example          # runtime config (real .env ignored)
├─ client/
│  ├─ index.html · vite.config.ts · tsconfig.json
│  └─ src/
│     ├─ main.tsx · App.tsx
│     ├─ types.ts               # client DTOs mirroring server contracts
│     ├─ api/client.ts          # typed REST client, ApiError mapping
│     ├─ state/                 # Auth, Echo (REST + WS), Prefs, Toast contexts
│     ├─ components/            # layout, sentence, terminal editor, matrix rain,
│     │                         # timelines, dialogs, password gate, icons
│     ├─ pages/                 # Echo, History, Archive, Season, Login, Register,
│     │  └─ admin/              # Settings, NotFound + full admin console
│     ├─ styles/                # theme tokens, base shell, app, pages, admin
│     └─ utils/format.ts
├─ server/
│  ├─ tsconfig.json
│  ├─ src/
│  │  ├─ index.ts               # bootstrap, root-path anchoring, shutdown
│  │  ├─ app.ts                 # server factory, middleware wiring, static serving
│  │  ├─ config.ts              # env parsing + hard loopback guard
│  │  ├─ realtime.ts            # ws hub, broadcasts, heartbeat, reconnect hello
│  │  ├─ db/
│  │  │  ├─ index.ts            # node:sqlite connection, PRAGMAs, migration, seed
│  │  │  ├─ schema.ts           # migration SQL
│  │  │  ├─ types.ts · mappers.ts
│  │  ├─ domain/                # token model, operations, typed errors
│  │  ├─ http/                  # routes.ts, middleware.ts, cookies.ts
│  │  ├─ security/              # scrypt, sessions, validation, rate limits
│  │  └─ services/              # auth, echo, season, moderation, reports,
│  │                            # settings, audit
│  └─ tests/
│     ├─ helpers/server.ts
│     ├─ unit/
│     └─ integration/
├─ scripts/                     # live smoke, browser UI flow, screenshot sweep, reset
├─ docs/                        # PRD, architecture, requirements, tests, QA, evidence
└─ data/
   └─ internet-echo.db          # generated, git-ignored
```

## 3. Data model

All timestamps are ISO-8601 UTC strings (`2026-11-26T11:00:00.000Z`). The app supplies
them; no database-local timezone logic. IDs are `INTEGER PRIMARY KEY`.

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE users (
  id                   INTEGER PRIMARY KEY,
  username             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash        TEXT NOT NULL,
  role                 TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  status               TEXT NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active','suspended','banned')),
  suspended_until      TEXT,
  last_edit_at         TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL
);

CREATE TABLE sessions (
  id           INTEGER PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE seasons (
  id                INTEGER PRIMARY KEY,
  status            TEXT NOT NULL CHECK (status IN ('active','closed')),
  starting_sentence TEXT NOT NULL,
  duration_seconds  INTEGER NOT NULL,
  starts_at         TEXT NOT NULL,
  ends_at           TEXT NOT NULL,
  closed_at         TEXT,
  created_by        INTEGER REFERENCES users(id),
  created_at        TEXT NOT NULL
);
-- At most one active season, enforced by the database itself.
CREATE UNIQUE INDEX one_active_season ON seasons(status) WHERE status = 'active';

CREATE TABLE echo_state (
  season_id  INTEGER PRIMARY KEY REFERENCES seasons(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  words      TEXT NOT NULL,              -- JSON array of uppercase tokens
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
);

CREATE TABLE revisions (
  id             INTEGER PRIMARY KEY,
  season_id      INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  version        INTEGER NOT NULL,
  actor_id       INTEGER REFERENCES users(id),
  actor_username TEXT NOT NULL,          -- snapshot label, survives account removal
  operation      TEXT NOT NULL CHECK (operation IN
                   ('create','replace','insert','delete','revert','admin_edit')),
  position       INTEGER,
  old_word       TEXT,
  new_word       TEXT,
  old_words      TEXT,                   -- JSON array before (null for create)
  new_words      TEXT NOT NULL,          -- JSON array after
  note           TEXT,
  created_at     TEXT NOT NULL,
  UNIQUE (season_id, version)
);
CREATE INDEX revisions_season_version_idx ON revisions(season_id, version DESC);

CREATE TABLE reports (
  id              INTEGER PRIMARY KEY,
  revision_id     INTEGER NOT NULL REFERENCES revisions(id),
  reporter_id     INTEGER NOT NULL REFERENCES users(id),
  reason          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open','resolved','dismissed')),
  created_at      TEXT NOT NULL,
  resolved_at     TEXT,
  resolved_by     INTEGER REFERENCES users(id),
  resolution_note TEXT
);
CREATE UNIQUE INDEX one_open_report_per_user_revision
  ON reports(reporter_id, revision_id) WHERE status = 'open';
CREATE INDEX reports_status_idx ON reports(status, created_at);

CREATE TABLE moderation_actions (
  id             INTEGER PRIMARY KEY,
  target_user_id INTEGER NOT NULL REFERENCES users(id),
  actor_id       INTEGER NOT NULL REFERENCES users(id),
  action         TEXT NOT NULL CHECK (action IN ('suspend','ban','lift')),
  reason         TEXT NOT NULL,
  expires_at     TEXT,
  created_at     TEXT NOT NULL
);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  actor_id    INTEGER REFERENCES users(id),
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  details     TEXT NOT NULL,             -- JSON object
  created_at  TEXT NOT NULL
);
CREATE INDEX audit_created_idx ON audit_log(created_at DESC);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
);
```

Seeded settings: `cooldown_seconds = 300`, `blocked_words = []`,
`season_tick_seconds = 10`.

### Migration strategy

A numbered in-code migration array applied inside a transaction; `PRAGMA user_version`
records the applied level. Migrations are append-only; existing migrations are never edited
after being applied. Phase 1 ships migration 1 (full schema) so later phases add data
semantics, not tables, except where genuinely needed.

## 4. The Echo engine (critical path)

### 4.1 Token model (`domain/tokens.ts`)

```
parseSentence(text): string[]        // split on single spaces, validate each token
validateWord(raw): {word} | error    // /^[A-Za-z]+$/ and 1..32 chars, uppercase
applyOperation(words, op, index, word?): string[] | error
```

Rules:

| Operation | Valid index | Word required | Result constraint |
| --- | --- | --- | --- |
| `replace` | `0 … n-1` | yes | length unchanged |
| `insert` | `0 … n` | yes | length ≤ 50 |
| `delete` | `0 … n-1` | no | length ≥ 1 (reject when `n = 1`) |

Every operation is pure and unit-tested before it ever touches SQL.

### 4.2 Accepted-edit transaction (pseudocode)

```
POST /api/echo/edit { baseVersion, op, index, word? }
  require authenticated member or admin
  if user banned/suspended -> 403
  validate op/index/word shape -> 422 VALIDATION_ERROR
  BEGIN IMMEDIATE
    season = SELECT ... WHERE status='active'
    if !season -> 409 NO_ACTIVE_SEASON
    state = SELECT ... FROM echo_state WHERE season_id = season.id
    if state.version != baseVersion -> ROLLBACK; 409 VERSION_CONFLICT (+current)
    cooldownRemaining(user, settings.cooldown_seconds)
      if member and > 0 -> ROLLBACK; 429 COOLDOWN_ACTIVE (+retryAfterSeconds)
    if member and word blocked -> ROLLBACK; 422 BLOCKED_WORD
    nextWords = applyOperation(state.words, op, index, word)
    if error -> ROLLBACK; 422
    nextVersion = state.version + 1
    INSERT revisions(season_id, nextVersion, actor, op, position,
                     old_word, new_word, old_words, new_words, now)
    UPDATE echo_state SET version, words, updated_at, updated_by
    UPDATE users SET last_edit_at = now WHERE id = actor
    if admin bypass: INSERT audit_log(action='admin.edit'|'admin.revert', ...)
  COMMIT
  broadcast { type:'echo.updated', revision, words, version }
  200 { version, words, revision, cooldown }
```

Any error inside the transaction rolls back everything, including cooldown consumption.
SQLite's single-writer lock plus `BEGIN IMMEDIATE` serializes concurrent edits; the version
check then makes all but one contender fail with `409`. Settings are read inside the same
transaction so a cooldown change cannot race an edit.

### 4.3 Cooldown

```
remaining = max(0, cooldownSeconds - floor((now - user.last_edit_at) / 1000))
```
Returned on `/api/state` for the current user and in every edit response so the client can
render a countdown. Client countdown is cosmetic; the server always recomputes. Setting
`cooldown_seconds = 0` disables it. Admin edits do not set the member cooldown clock
(D-04), but do record `audit_log` and revision rows.

### 4.4 Season closing

```
onBoot() and every 10 s:
  BEGIN IMMEDIATE
    expired = SELECT id FROM seasons WHERE status='active' AND ends_at <= now
    if expired:
      UPDATE seasons SET status='closed', closed_at=now WHERE id=? AND status='active'
      INSERT audit_log(action='season.auto_close', ...)
  COMMIT
  if closed: broadcast { type:'season.closed', seasonId }
```
Closing does not mutate `echo_state` or revisions, so archives are inherently read-only once
the season is no longer active. All write endpoints resolve the active season at transaction
time, so a season can never receive an edit after close, even if a broadcast is delayed.

## 5. HTTP API

Base: `/api`. JSON in/out. Auth via `echo_session` cookie. Errors use:

```json
{ "error": { "code": "VERSION_CONFLICT", "message": "…", "details": { … } } }
```

### 5.1 Public / member

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/state` | optional | Active season, words, version, cooldown, server time |
| GET | `/api/history?seasonId=&beforeVersion=&limit=25` | public | Revision page, newest first |
| GET | `/api/seasons` | public | All seasons (active + closed summaries) |
| GET | `/api/seasons/:id` | public | Season detail + final state + metadata |
| GET | `/api/auth/me` | optional | Current user or `null` |
| POST | `/api/auth/register` | public | Create member, auto-login |
| POST | `/api/auth/login` | public | Session cookie |
| POST | `/api/auth/logout` | member | Revoke session |
| POST | `/api/auth/password` | member | Change own password |
| POST | `/api/echo/edit` | member | CAS edit (replace/insert/delete) |
| POST | `/api/reports` | member | Report a revision |
| GET | `/api/reports/mine` | member | Own reports |

### 5.2 Admin

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/admin/overview` | Counts + active season + open reports |
| GET | `/api/admin/users?query=&cursor=` | User list with status |
| PATCH | `/api/admin/users/:id/role` | Promote/demote (cannot remove last admin/self) |
| POST | `/api/admin/users/:id/suspend` | `{reason, durationSeconds}` |
| POST | `/api/admin/users/:id/ban` | `{reason}` |
| POST | `/api/admin/users/:id/lift` | `{reason}` |
| GET | `/api/admin/reports?status=` | Report queue |
| POST | `/api/admin/reports/:id/resolve` | `{note}` |
| POST | `/api/admin/reports/:id/dismiss` | `{note}` |
| POST | `/api/admin/echo/edit` | Audited direct edit `{baseVersion, op, index, word?, reason}` |
| POST | `/api/admin/echo/revert` | `{targetVersion, baseVersion, reason}` |
| POST | `/api/admin/seasons` | `{startingSentence, durationSeconds}` |
| GET | `/api/admin/settings` | Cooldown + blocked words |
| PATCH | `/api/admin/settings` | `{cooldownSeconds?, blockedWords?}` |
| GET | `/api/admin/audit?beforeId=&limit=50` | Audit feed |

### 5.3 Status codes

`200/201` success · `204` logout · `400` malformed JSON · `401 UNAUTHENTICATED` ·
`403 FORBIDDEN | ACCOUNT_SUSPENDED | ACCOUNT_BANNED | LAST_ADMIN` ·
`404 NOT_FOUND` · `409 VERSION_CONFLICT | NO_ACTIVE_SEASON | SEASON_CLOSED | USERNAME_TAKEN` ·
`422 VALIDATION_ERROR | BLOCKED_WORD` · `429 COOLDOWN_ACTIVE | RATE_LIMITED` · `500 INTERNAL`.

The `409 VERSION_CONFLICT` body always includes `details.current = { version, words }` so the
UI can re-render immediately without a second round trip.

## 6. WebSocket protocol

Endpoint `GET /ws` (upgrade). Cookie auth is optional; guests receive public events.

Server → client messages:

| Type | Payload | Notes |
| --- | --- | --- |
| `hello` | `{ user, season, echo, cooldown, serverTime }` | Sent on every connect/reconnect |
| `echo.updated` | `{ seasonId, echo, revision }` | After each accepted edit |
| `season.changed` | `{ season, echo }` | Admin created a season |
| `season.closed` | `{ seasonId, season }` | Auto-close; final season snapshot included |
| `settings.updated` | `{ cooldownSeconds }` | Admin changed cooldown |
| `user.updated` | `{ user }` | Self status/role change; clients refresh auth |
| `report.created` | `{ report }` | Admins only |
| `notice` | `{ level, message }` | Moderation/system banner |
| `pong` | `{ t }` | Heartbeat reply |

Client → server: `{ type: "ping" }`, `{ type: "resync" }`.

Broadcast policy: `echo.updated` and season events go to all sockets; `report.created` and
sensitive moderation details go only to sockets whose session role is `admin`. The hub
keeps a socket-to-user map and re-evaluates roles from the database on privileged sends.
Reconnect: the server sends a fresh `hello` snapshot on every connection; the client
reconnects with exponential backoff and replaces local state with that snapshot. A `resync`
message is also supported for manual refresh.

## 7. Frontend architecture

### Routes

| Route | Access | Content |
| --- | --- | --- |
| `/` | public | Immersive live echo + terminal editor |
| `/history` | public | Paginated revision timeline |
| `/archive` | public | Season index; `/archive/:id` archive record |
| `/login`, `/register` | public | Terminal-styled auth |
| `/settings` | public | Theme + motion preferences |
| `/admin` | admin | Overview |
| `/admin/users` | admin | Role, suspend, ban |
| `/admin/reports` | admin | Moderation queue |
| `/admin/seasons` | admin | Create season, view status |
| `/admin/audit` | admin | Audit feed |
| `/admin/settings` | admin | Cooldown + blocked words |

### State and data flow

- `AuthProvider`: `/api/auth/me` on boot; login/logout/register mutations; exposes user,
  role, `mustChangePassword`, suspension state.
- `EchoProvider`: initial `/api/state`, then WebSocket patches; keeps `version` as the
  single source for edit submissions; exposes a local 1-second countdown seeded from the
  server's `cooldown.remaining` on state changes.
- `PrefsProvider`: theme and motion from `localStorage`, defaulting from
  `prefers-color-scheme` / `prefers-reduced-motion`; applies `data-theme` and
  `data-motion` on `<html>`.
- No client-side sentence mutation before server confirmation. A submitted edit shows a
  pending state; success animates the new word; `409` opens a conflict panel with the
  updated sentence and the user's intended operation pre-filled.
- All server errors map to typed codes with human copy; unknown errors show a generic
  terminal line and log to console only.

### Visual system

- Fullscreen layered background: CSS grid (perspective) → scanlines/noise → canvas Matrix
  rain → content. Canvas is the only JS animation; the rest is CSS with reduced-motion
  overrides.
- Typography: local monospace stack; headings with neon glow, body dimmed green; light
  theme uses ink/green on paper.
- Floating terminal editor: draggable-looking but position-stable panel with title bar,
  prompt `echo@160:~$`, operation tabs, index/word inputs, live preview, submit; mobile
  becomes a bottom sheet with focus trap and backdrop.
- Word interaction: each token is a button; clicking a word opens the editor in `replace`
  mode; separators expose an `insert` affordance on hover/focus; delete requires explicit
  selection (no accidental removal).
- Motion presets scale: Full (rain + full transitions + typing), Balanced (rain at lower
  density, subtle transitions), Reduced (static grid, no rain, instant transitions),
  Off (static everything).
- Accessibility: semantic landmarks, keyboard paths for every action, visible focus,
  `aria-live` for version/cooldown updates, contrast checked for both themes, canvas
  `aria-hidden`, respects reduced motion.

## 8. Security model

| Threat | Mitigation |
| --- | --- |
| Password theft from DB | scrypt with per-user salt; hashes only |
| Session theft | HttpOnly + SameSite=Lax cookie; hashed server-side tokens; revocable; expiry |
| CSRF | SameSite=Lax + same-origin `Origin` check on all non-GET requests |
| XSS | React escaping; no `dangerouslySetInnerHTML`; strict CSP; user text rendered as text |
| SQL injection | Parameterized statements only; no string-built SQL |
| Privilege escalation | Role/status loaded from DB per request; never trusted from client |
| Brute force | Login rate limit (5 failures / 15 min / username), generic error copy |
| Spam edits/reports | Cooldown; report limit 10/hour; payload size limits |
| Race conditions | `BEGIN IMMEDIATE` + version CAS; single-writer SQLite |
| Path traversal / file exposure | Static server serves only `client/dist`, resolved with allowlist |
| Clickjacking | `X-Frame-Options: DENY` / `frame-ancestors 'none'` |
| Information leakage | No stack traces to clients; no PII in logs; generic 500 body |

Headers on all responses: `Content-Security-Policy` (self only; Vite HMR relaxed in dev
only), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
`X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.

Deferred for local MVP (documented, not silently omitted): TLS (loopback only), account
recovery (no email), 2FA, audit retention/export, database encryption at rest.

## 9. Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Loopback bind only; non-loopback hosts are refused |
| `PORT` | `8787` | API/WS (and static in production-style run) |
| `DATABASE_PATH` | `./data/internet-echo.db` | SQLite file (resolved from repo root) |
| `SESSION_TTL_SECONDS` | `604800` | Session lifetime |
| `COOKIE_SECURE` | `false` | Set true only under HTTPS |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | none | First-boot admin seed; missing = refuse boot |
| `ADMIN_FORCE_PASSWORD_CHANGE` | `true` | Force seeded admin password change (demo `.env` uses false) |
| `COOLDOWN_SECONDS` | `300` | Seeds the DB setting on first boot |
| `SEASON_TICK_SECONDS` | `10` | Expiry check interval |
| `ALLOWED_ORIGINS` | unset | Optional comma-separated extra origins for the CSRF check |

Runtime-changeable settings live in the database (`cooldown_seconds`, `blocked_words`) and
take effect immediately; environment values only seed them on first boot.

## 10. Operational notes

- Graceful shutdown: stop ticker, close WS server, `db.close()`, exit.
- Logs: single-line tagged console output — method/path/status/duration, edit version,
  season close, auth failures. No passwords, tokens, or cookies.
- Backup: stop the server, copy `data/internet-echo.db` (plus `-wal`/`-shm` if present), or
  run `PRAGMA wal_checkpoint(TRUNCATE)` before copying.
- Reset for QA: delete `data/*.db*` and restart; admin reseeds from `.env`.
- Clock: the server is authoritative for cooldown and season expiry; client clocks are
  corrected from `serverTime` in `/api/state` and `hello`.

## 11. Deliberate non-goals

Multiple sentences, punctuation, non-English text, OAuth/email, public deployment, horizontal
scaling, Redis, ORMs, UI kits, image assets, and client-trusted permissions. Any addition is a
scope change requiring owner approval.

## 12. As-built verification (2026-11-26)

The delivered implementation matches this design with the following confirmed details:

| Area | As built |
| --- | --- |
| Runtime | Node `24.17.0`, Express `4.22.3`, `ws` `8.23.0`, SQLite `3.53.0` via `node:sqlite` |
| Client | React `18.3.1`, React Router `7.18.7`, Vite `6.4.6`, hand-written CSS, canvas Matrix rain, no UI kit |
| Workspaces | npm workspaces; server anchors cwd to the repo root for `.env`, DB, and `client/dist` |
| Loopback | Hard guard: any non-loopback `HOST` refuses startup; no bypass flag exists |
| Admin seed | Refuses boot without credentials; optional forced password rotation |
| Auth | scrypt `N=16384,r=8,p=1`; SHA-256-hashed opaque session tokens; HttpOnly SameSite=Lax |
| CSRF | SameSite cookie + same-origin `Origin` check on mutations |
| Concurrency | `BEGIN IMMEDIATE` + version CAS; 10-way test yields exactly one winner |
| Cooldown | Server transaction-enforced, default 300 s, admin runtime setting |
| Seasons | Partial unique index, ticker + lazy expiry, startup sweep, immutable archives |
| Audit | Append-only `audit_log`; no API to modify/delete entries |
| Word rules | A–Z only, 1–50 words, 1–32 letters per word, normalized uppercase |
| Realtime | Full `hello` snapshots, broadcast events, heartbeat, exponential client backoff |
| Verification | 69/69 backend tests, 17/17 browser checks, 16-page screenshot sweep, 0 external requests, 0 dependency vulnerabilities |

See [TEST-REPORT.md](TEST-REPORT.md) for commands, actual output, and evidence paths.

