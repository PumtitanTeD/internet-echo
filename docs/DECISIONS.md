# Decision Log — Internet Echo #160

**Status: Accepted and implemented.** The owner supplied `MASTER_PROMPT_ONE_SHOT_EN.md`,
authorizing a complete one-shot build and superseding routine Gate 0 approval. The decisions
below were the working contract for that build and are recorded here as the as-built log.
Any future change is a product change and requires owner approval.

| ID | Decision | Status |
| --- | --- | --- |
| D-01 | Stack and dependency footprint | Implemented |
| D-02 | Sentence token model and canonical form | Implemented |
| D-03 | Concurrency protocol (CAS) | Implemented |
| D-04 | Admin edit privileges and audits | Implemented |
| D-05 | Authentication and session design | Implemented |
| D-06 | Season lifecycle and duration bounds | Implemented |
| D-07 | Suspension vs ban semantics | Implemented |
| D-08 | Report visibility and workflow | Implemented |
| D-09 | Real-time protocol and resync | Implemented |
| D-10 | Local ports and run model | Implemented |
| D-11 | Theme, motion, and asset policy | Implemented |
| D-12 | Admin bootstrap and secrets | Implemented |

As-built deltas from the original proposal:

- The `ALLOW_NON_LOCAL` escape hatch was removed; non-loopback hosts are always refused.
- Admin forced password rotation is configurable; the bundled demo `.env` uses `false` for
  immediate review, while `.env.example` recommends `true`.
- Client reconnect relies on the server's full `hello` snapshot on every connection rather
  than a version-diff resync; a manual `resync` message is also supported.
- An additional guard blocks suspended accounts from admin endpoints even if promoted.
- Word length is capped at 32 letters as an operational abuse guard.
---

## D-01 — Stack and dependency footprint

**Context.** The owner suggested React, TypeScript, Vite, Node.js, WebSocket, and local
SQLite, and asked to keep dependencies lightweight. The owner labeled stack choices as
proposals requiring approval. The machine has Node 24.17, npm 11.13, and git; `pnpm` and
the `sqlite3` CLI are absent.

**Decision.**
- Client: React 18 + TypeScript + Vite, hand-written CSS (no UI library, no Tailwind).
- Server: Node.js 24 + TypeScript, Express for HTTP, `ws` for WebSocket.
- Database: SQLite through the built-in `node:sqlite` module (verified working), WAL mode.
- Runtime dependencies limited to `express`, `ws`, and React packages. No ORM, no auth
  framework, no validation library — hand-written validators with unit tests.
- npm workspaces (`client`, `server`) and a single root `package.json`; npm only.
- Dev tooling: `typescript`, `tsx`, `vite`, `@vitejs/plugin-react`, `vitest`, `@types/*`.

**Alternatives considered.** `better-sqlite3` (native build risk), Prisma (heavy), Next.js
(server/client boundary overkill for one page), Socket.IO (larger than needed), Tailwind
(extra build layer and harder bespoke art direction).

**Consequences.** Small, auditable dependency tree; one language across the stack; SQLite
is single-writer but our workload is one sentence and a handful of local users. Node's
`node:sqlite` API is newer than `better-sqlite3`; we isolate it behind a small `db.ts`
module so a swap is contained.

**Owner action.** Approve or request a different stack before Phase 1.

---

## D-02 — Sentence token model and canonical form

**Context.** The spec requires A–Z only, 1–50 words, space-separated ASCII words with no
punctuation, but does not define case or input handling.

**Decision.**
- A token is a maximal run of ASCII letters. Canonical storage is **uppercase**.
- Clients may type lowercase; the server normalizes to uppercase after validating
  `^[A-Za-z]+$`. The UI displays uppercase.
- Punctuation, digits, spaces inside words, emoji, accented letters, and empty strings are
  **rejected with a field error**, never stripped or transliterated.
- Words are joined by exactly one space; no leading/trailing whitespace is stored.
- Sentence length is enforced as 1–50 **after** the operation, inside the transaction.
- Operational guard: a single word is limited to **1–32 letters** (a 50-word sentence is
  at most ~1,650 characters). This is an abuse guard, not a visible product limit.

**Alternatives.** Preserve user casing (breaks dedupe/filtering expectations, inconsistent
display), strip invalid characters (hides errors, enables smuggling), lowercase canonical
form (less hacker aesthetic). None accepted.

**Consequences.** Deterministic diffs, simple word filtering, predictable wrap rendering.
The 32-letter guard must be reflected in the UI's input maxlength and error copy.

**Owner action.** Confirm uppercase canonical form and the 32-letter guard.

---

## D-03 — Concurrency protocol (CAS)

**Context.** Multiple browsers may edit simultaneously; the spec requires server-authoritative
first-commit-wins with atomic version control.

**Decision.**
- Each client submits `baseVersion` — the `echo_state.version` it rendered.
- The server opens a `BEGIN IMMEDIATE` transaction, reads the active season's state, and
  rejects with `409 VERSION_CONFLICT` (including current words, version, and actor) if
  `baseVersion` is stale.
- On success it validates the operation, inserts revision `version + 1`, updates
  `echo_state`, sets the actor's `last_edit_at`, commits, then broadcasts.
- Version starts at `0` for the admin-authored starting sentence and increments by exactly 1.
- Clients do not auto-retry blindly; on `409` they refresh and re-present the user's intent
  against the new sentence state.

**Alternatives.** Last-write-wins (loses edits silently), client-generated vector clocks
(unnecessary for one sentence), pessimistic lock held across the WebSocket session (blocks
other users, complicates disconnect handling), database-level `UPDATE … WHERE version = ?`
alone (works, but `BEGIN IMMEDIATE` also covers cooldown, validation, and history insert in
one serialized unit).

**Consequences.** At most one accepted edit per version, no gaps, no lost updates. The
409 response is a first-class UI state, not an error toast only.

**Owner action.** Approve the conflict UX expectation: a stale edit is not applied and the
user is asked to re-apply it to the updated sentence.

---

## D-04 — Admin edit privileges and audits

**Context.** Admin can "direct edit with audit" and "revert with audit"; the spec does not
say whether admin is subject to cooldown or the blocked-word filter.

**Decision.**
- Member edits are subject to cooldown, word filter, and season state.
- Admin direct edits and reverts **bypass cooldown and the blocked-word filter**, but are
  recorded as normal revisions (`admin_edit` / `revert`) plus an `audit_log` entry with the
  admin's id, target version, reason note, and before/after snapshots.
- Admins **cannot** edit a closed/archived season, and cannot delete history.
- Admin actions never reset or fake version numbers; a revert is a new version whose content
  equals an older revision.
- Reverts require a short reason (stored in `revisions.note` and `audit_log`).

**Alternatives.** Subject admins to cooldown and filter (safer but makes urgent moderation
slow, and a blocked word could prevent cleanup of that same word). Bypass silently without
audit (rejected; audit is mandatory).

**Consequences.** Powerful but fully attributable admin capability. UI must warn that admin
edits are public and audited. This is the decision most in need of explicit owner signoff.

**Owner action.** Confirm admin bypass scope, or require cooldown/filter for admins too.

---

## D-05 — Authentication and session design

**Context.** Username/password auth is required; the app is local-only and must not add
heavy dependencies.

**Decision.**
- Registration: username 3–24 chars `[A-Za-z0-9_]+`, case-insensitive unique; password
  8–128 chars; optional display of password strength in UI only (never stored).
- Passwords hashed with `scrypt` (`N=16384, r=8, p=1`, 64-byte key, 16-byte per-user salt)
  using `node:crypto`, stored as `scrypt$N$r$p$salt$hash`; verification uses
  `timingSafeEqual`.
- Sessions: 32-byte random token in an `HttpOnly`, `SameSite=Lax`, `Path=/` cookie
  (`Secure` only when configured); only a SHA-256 hash is stored server-side; 7-day TTL;
  logout deletes the row; expired sessions are purged on access.
- Mutating requests require a same-origin `Origin`/`Referer` check (CSRF defense in depth).
- Login failures are rate-limited per username (5 failures / 15 minutes, in-memory);
  responses do not reveal whether the username exists.
- Role checks happen in middleware on every protected route, never in the client.
- Suspended/banned status is re-checked from the database on each request, so a ban takes
  effect immediately and existing sessions are revoked.

**Alternatives.** JWT (no revocation without extra state), bcrypt (needs native dependency),
signed cookies (revocation friction), HTTP Basic (poor UX and no logout).

**Consequences.** Stateful sessions in SQLite, simple and revocable. Local HTTP means the
cookie is not `Secure` by default; documented as local-only.

**Owner action.** Approve auth parameters and the absence of password recovery in the MVP.

---

## D-06 — Season lifecycle and duration bounds

**Context.** The spec requires admin-defined starting sentence and duration, auto-close and
archive on expiry, and manual admin-only restart.

**Decision.**
- States: `active` and `closed`. Exactly one active season, enforced by a partial unique
  index.
- Creating a season requires: starting sentence passing D-02 validation, duration
  **60 seconds – 30 days**, and no other active season.
- `ends_at = starts_at + duration`; stored in UTC ISO-8601.
- The starting sentence is revision `0` with operation `create` and the admin as actor.
- Auto-close: a server ticker (default every 10 s) plus a lazy check on `/api/state`
  closes any `active` season whose `ends_at <= now`; closing sets `closed_at`, sets status
  `closed`, and broadcasts `season.closed`. A restart evaluates the same condition on boot.
- Closing is idempotent and transactional; the archive keeps the final sentence, version,
  revision history, and metadata. Archived seasons are read-only for everyone.
- No auto-start of the next season; the homepage shows a "season closed" state until an
  admin opens one.

**Alternatives.** Cron/scheduler dependency (unnecessary), client-driven close (unreliable),
auto-start next season (violates spec), scheduled future seasons (out of scope).

**Consequences.** A short grace period between expiry and archive broadcast (≤ tick interval),
which is acceptable locally. Ticker must not hold the DB busy; it is a single cheap query.

**Owner action.** Confirm duration bounds and the ≤10 s close latency.

---

## D-07 — Suspension vs ban semantics

**Context.** Admin can temporarily suspend and permanently ban, but read/write effects are
not specified.

**Decision.**
- **Suspended** (temporary, with `suspended_until`): may log in and read; cannot edit,
  report, or receive edit-related UI; existing sessions stay valid but mutations return
  `403 ACCOUNT_SUSPENDED`. Expiry is evaluated on each request; an expired suspension is
  lifted lazily and an audit entry is written.
- **Banned** (permanent): cannot log in (`403 ACCOUNT_BANNED`); all sessions revoked
  immediately; treated as a guest for reads.
- Only admins can suspend/ban/lift; admins cannot suspend or ban themselves or the last
  remaining admin (guard against lockout).
- Every action records actor, target, reason, expiry, timestamp in `moderation_actions`
  and `audit_log`.

**Alternatives.** Block login for suspended users (simpler but harsher and no way to see
the sentence while suspended), IP bans (unnecessary locally and privacy-hostile).

**Consequences.** Clear, reversible moderation. UI must show suspension reason/expiry to the
affected user.

**Owner action.** Confirm read-only login for suspended members.

---

## D-08 — Report visibility and workflow

**Context.** Members can report revisions; admins review reports. Visibility of reported
content and report resolution are unspecified.

**Decision.**
- Reports are visible to admins only; a member sees only their own submitted reports.
- Report fields: revision id, reason 5–500 chars, created_at, status
  `open | resolved | dismissed`, resolver, resolution note (optional but encouraged).
- One open report per member per revision; duplicate submissions are idempotent.
- Reported revisions remain publicly visible until an admin acts; admins may revert,
  dismiss, warn, suspend, or ban. There is no automated hiding in the MVP.
- Resolving a report does not itself modify the sentence; any revert is a separate audited
  revision.
- Reports are rate-limited to 10 per member per hour.

**Alternatives.** Auto-hide reported revisions (trivially abusable by one member), public
report counts (adds social pressure without moderation value), anonymous reports (spec says
member).

**Consequences.** Moderation queue is the only place reports surface. Report button lives in
the revision timeline, not on every word.

**Owner action.** Confirm no auto-hiding of reported revisions.

---

## D-09 — Real-time protocol and resync

**Context.** Live updates are required; multiple tabs and reconnects must converge.

**Decision.**
- Single WebSocket endpoint `/ws`, same origin, cookie-authenticated when present.
- Server → client envelope: `{ type, payload, serverTime }`; types:
  `hello` (state snapshot + `serverVersion`), `echo.updated` (revision + full words +
  version), `season.changed`, `season.closed`, `user.updated` (self status change),
  `report.created` (admins only), `notice` (moderation/system message), `pong`.
- Client → server: `ping`, `resync`.
- On every connect/reconnect the server sends a full `hello` snapshot; the client replaces
  local state with it. Full-state messages make missed events harmless.
- Server heartbeat every 30 s; client reconnects with exponential backoff (0.8 s → 15 s).
  Broadcasts are best-effort; REST remains the source of truth.
- Broadcasts are not persisted; they are derived from committed database state.

**Alternatives.** Socket.IO (heavier, unnecessary fallback layers), SSE (one-way only; edits
would remain REST-only), no version resync (clients can silently diverge).

**Consequences.** Slightly chattier snapshots (≤50 words), trivial bandwidth locally.
Reconnect logic is a tested requirement (D-09 → Phase 3 tests).

**Owner action.** Approve full-snapshot broadcasts over per-character deltas.

---

## D-10 — Local ports and run model

**Context.** The app must run locally with documented commands and no deployment artifacts.

**Decision.**
- Dev: `npm run dev` starts the API/WS server on `127.0.0.1:8787` and Vite on
  `127.0.0.1:5173`; Vite proxies `/api` and `/ws` to the server.
- Production-style local: `npm run build && npm start` — the server serves the built
  client from `client/dist` and the API/WS on `127.0.0.1:8787`.
- All binds are loopback; `HOST` defaults to `127.0.0.1` and the server refuses any
  non-loopback host outright. There is no bypass flag in the MVP.
- No Docker, reverse proxy, TLS, or CI/CD configuration.
- Database file at `./data/internet-echo.db` (git-ignored); `data/` is created on boot.

**Alternatives.** Single-port dev server with Vite middleware (couples frontend HMR to the
API process), fixed port 3000 (more collisions), HTTPS locally (self-signed friction with no
security benefit on loopback).

**Consequences.** Two processes in dev; one in production-style run. Port conflicts are
detected and reported with a clear error.

**Owner action.** Confirm ports 5173 (dev UI) and 8787 (API/WS).

---

## D-11 — Theme, motion, and asset policy

**Context.** The brief calls for immersive hacker art direction, dark/light themes, and rich
configurable animations, while staying lightweight and local.

**Decision.**
- Two themes: `dark` (near-black `#05080a`, neon green `#39ff14` accents, cyan highlights)
  and `light` (white/paper with deep green). Persisted in `localStorage`; initial value
  follows `prefers-color-scheme`.
- Motion presets: **Full**, **Balanced**, **Reduced**, **Off**, persisted in `localStorage`.
  Default is **Balanced**, or **Reduced** when `prefers-reduced-motion: reduce`.
- Effects: canvas Matrix code rain (DPR-capped, paused when tab hidden, off in Reduced/Off),
  CSS cyberpunk grid with parallax disabled on mobile, scanlines, terminal typing and
  caret effects, glitch transitions — all with static fallbacks.
- No external fonts, icon packs, images, or CDNs. Fonts use local system monospace stacks
  (`ui-monospace, SFMono-Regular, Consolas, "Cascadia Mono", monospace`); any decorative
  glyphs come from inline SVG or Unicode.
- Layout is responsive at 360 px width upward; the editor is a floating terminal panel on
  desktop and a bottom-sheet dialog on mobile.

**Alternatives.** Framer Motion (dependency weight for a handful of transitions),
Three.js (excessive for code rain), remote Google Fonts (violates local/offline rule).

**Consequences.** Custom CSS and a small canvas renderer; reduced-motion must be a real,
tested path, not a toggle that only hides some effects.

**Owner action.** Confirm the palette direction and that "Reduced" is the accessibility
default when the OS asks for it.

---

## D-12 — Admin bootstrap and secrets

**Context.** The MVP needs an initial admin without a setup wizard or default credentials
that could be forgotten and shipped.

**Decision.**
- On first boot, if no admin exists, the server creates one from `ADMIN_USERNAME` and
  `ADMIN_PASSWORD` in `.env`.
- If those variables are missing, the server refuses to start and prints instructions
  instead of creating a default `admin/admin`.
- `.env` is git-ignored; `.env.example` contains placeholders only. The server never logs
  passwords or session tokens.
- `ADMIN_FORCE_PASSWORD_CHANGE=true` marks the seeded admin as `must_change_password`;
  the UI blocks all admin routes until a new password is set.
- Additional admins are created only by an existing admin (role change), never by public
  registration. Registration always creates members.
- The database stores only the scrypt hash. The local `.env` still contains the bootstrap
  password until the owner removes or rotates it.

**Alternatives.** Hardcoded default admin (insecure), first-visitor-becomes-admin
(race-prone), CLI-only user creation (extra friction for the owner).

**Consequences.** Setup requires the owner to choose credentials before first run; this is
documented in the Phase 1 quickstart.

**Owner action.** Confirm the env-seeded admin approach and forced password change.

---

## Approval

Approving Gate 0 approves D-01 through D-12. Any later change is a product change: it must
be written here, approved, and reflected in [REQUIREMENTS.md](REQUIREMENTS.md) before code.
