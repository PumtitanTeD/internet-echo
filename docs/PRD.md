# Product Requirements Document — Internet Echo #160

**Status:** Delivered local MVP · **Scope:** single machine, localhost only
**Source of truth:** `spec.json` (project #160), owner brief, and the one-shot build
authorization. Requirement traceability lives in [REQUIREMENTS.md](REQUIREMENTS.md).

---

## 1. Product summary

Internet Echo is an experimental social toy: a single shared English sentence that a community
mutates one word at a time. It is designed to be watched as much as used — a large sentence
floating over a live hacker-terminal interface, with every edit attributed and every version
kept forever.

The MVP proves the complete loop: identity, one-word editing, server-enforced pacing,
simultaneous editors, a live audience, finite seasons, permanent archives, and moderation.

## 2. Goals

1. Make a single shared sentence feel alive and consequential.
2. Guarantee no lost or silently overwritten edits under concurrency.
3. Make every change attributable, ordered, and permanent.
4. Give an admin enough power to run and moderate the experiment safely.
5. Deliver a polished, immersive, responsive interface that works entirely offline.

## 3. Non-goals

Public hosting, multi-instance scaling, multiple concurrent sentences, punctuation-aware
tokenization, non-English sentences, email/OAuth/password recovery, analytics, monetization,
native apps, and any external service. These are outside the locked MVP scope.

## 4. Roles

| Role | Authentication | Capabilities |
| --- | --- | --- |
| Guest | none | Read live sentence, history, seasons, archives |
| Member | username + password | Read; replace/insert/delete one word; report revisions |
| Suspended member | session (read-only) | Read; cannot edit or report until expiry |
| Banned member | none | Read as guest; cannot log in |
| Admin | username + password | Everything members can do, plus moderation, configuration, seasons, audited direct edits/reverts |

Registration always creates a member. Admins are created by first-boot bootstrap or promoted by
an existing admin.

## 5. Core user journeys

### Guest
1. Opens the home page and sees the current season, sentence, version, word count, and countdown.
2. Clicks words — nothing happens (read-only); a prompt invites login.
3. Browses the revision timeline and archive read-only.

### Member
1. Registers or logs in.
2. Clicks a word → terminal editor opens in Replace mode; or clicks a `+` between words → Insert
   mode with before/after anchor selection.
3. Edits, previews, and commits one operation.
4. On success, sees a new version, live animation, and a cooldown countdown.
5. If the sentence changed first, sees a collision panel with the live sentence and their draft
   preserved.
6. Can report a revision from the timeline.

### Admin
1. Logs in and opens the admin console.
2. Opens a season with a validated starting sentence and duration/end time.
3. Configures cooldown and blocked words.
4. Reviews the report queue and resolves/dismisses.
5. Suspends, bans, lifts, or promotes users.
6. Direct-edits or reverts with a mandatory reason; every action appears in the audit log.
7. Watches the season expire and archive automatically, then opens the next one.

## 6. Functional requirements

### 6.1 Shared sentence

| ID | Requirement |
| --- | --- |
| FR-1 | Exactly one active season and one shared sentence at a time. |
| FR-2 | Tokens are ASCII letters `A–Z`; input may be lowercase and is stored uppercase. |
| FR-3 | Tokens are space-separated; punctuation, digits, symbols, emoji, tabs, and newlines are rejected. |
| FR-4 | The sentence must contain 1–50 words after every operation. |
| FR-5 | A single word is limited to 32 letters as an abuse guard. |
| FR-6 | Members perform exactly one Replace, Insert, or Delete per accepted edit. |
| FR-7 | Replace targets index `0…n-1`; Insert targets slot `0…n`; Delete targets `0…n-1` and is blocked at 1 word. |
| FR-8 | Repeated words are addressed by index, never by value. |
| FR-9 | Insertion offers before/after selection relative to an anchor word. |
| FR-10 | No-op replacements, multi-word input, out-of-range indices, and invalid words are rejected. |

### 6.2 Concurrency and history

| ID | Requirement |
| --- | --- |
| FR-20 | The client submits the version it rendered; the server is authoritative. |
| FR-21 | Validation, cooldown, compare-and-swap, revision insert, state update, and audit are one transaction. |
| FR-22 | The first valid commit wins; stale commits receive HTTP 409 with the latest words/version. |
| FR-23 | The UI never silently discards a draft; it offers a sync-and-review path. |
| FR-24 | Every accepted edit creates an immutable revision with actor, time, operation, position, old/new word, full snapshots, and version. |
| FR-25 | Version starts at 0 for the starting sentence and increments by exactly 1. |
| FR-26 | History is append-only; no role can delete or rewrite a revision. |

### 6.3 Cooldown

| ID | Requirement |
| --- | --- |
| FR-30 | Default cooldown is 300 seconds per account between accepted edits. |
| FR-31 | Cooldown is enforced server-side in the edit transaction. |
| FR-32 | Rejected edits do not consume cooldown. |
| FR-33 | Admin can change the cooldown at runtime (0–86,400 seconds); it applies immediately. |
| FR-34 | Admin direct edits and reverts bypass cooldown and are audited. |

### 6.4 Authentication and sessions

| ID | Requirement |
| --- | --- |
| FR-40 | Register/login with username and password; usernames are unique case-insensitively. |
| FR-41 | Passwords are hashed with scrypt and per-user salts; plaintext is never stored or returned. |
| FR-42 | Sessions are server-side, opaque, HttpOnly, SameSite=Lax, and revocable. |
| FR-43 | Logout revokes the session; password change rotates all sessions. |
| FR-44 | Login failures are rate-limited; responses do not reveal whether a username exists. |
| FR-45 | Suspended users can read but not edit/report; banned users cannot log in and lose sessions. |
| FR-46 | Admins cannot ban/suspend admins or themselves; the last admin cannot be demoted. |
| FR-47 | First-boot admin is seeded from environment; no default credentials; missing config refuses boot. |

### 6.5 Seasons and archives

| ID | Requirement |
| --- | --- |
| FR-50 | Only an admin can open a season, with a validated starting sentence and duration/end time. |
| FR-51 | Duration is 1 minute – 30 days; exactly one season may be active (database-enforced). |
| FR-52 | Expired seasons close automatically (ticker + lazy check + startup recovery). |
| FR-53 | Closing archives the final sentence, metadata, and complete revision history. |
| FR-54 | Archived seasons are read-only for everyone, including admins. |
| FR-55 | The next season never auto-starts; an admin must open it. |

### 6.6 Moderation and admin

| ID | Requirement |
| --- | --- |
| FR-60 | Server-side blocked-word filter applies to member edits, case-insensitively. |
| FR-61 | Members can report revisions with a 5–500 character reason; duplicates are idempotent. |
| FR-62 | Admins can resolve or dismiss reports with an optional note. |
| FR-63 | Admins can temporarily suspend (expiring), permanently ban, and lift restrictions. |
| FR-64 | Admin direct edits and reverts create new revisions and audit records with a reason. |
| FR-65 | Reverting restores content as a new version; it never deletes history. |
| FR-66 | Every privileged action is written to a durable, append-only audit log. |
| FR-67 | Admin can review users, reports, seasons, revisions, and audit activity. |

### 6.7 Real-time

| ID | Requirement |
| --- | --- |
| FR-70 | Every accepted edit, season change, and configuration change is broadcast over WebSocket. |
| FR-71 | New connections receive a full state snapshot; clients resync from snapshots. |
| FR-72 | Clients reconnect with exponential backoff; broadcasts are best-effort and REST is authoritative. |
| FR-73 | Admin-only report notifications are delivered only to admin sockets. |

## 7. Experience requirements

| ID | Requirement |
| --- | --- |
| UX-1 | Immersive full-screen experimental hacker art direction. |
| UX-2 | Matrix code rain, cyberpunk grid, scanlines, terminal/HUD details, readable large sentence. |
| UX-3 | Dark theme: near-black + neon green; light theme: white/paper + deep green. |
| UX-4 | Theme persists across visits. |
| UX-5 | Full / Balanced / Reduced / Off motion presets, persisted; reduced-motion OS preference respected. |
| UX-6 | Floating terminal editor on desktop; bottom sheet on mobile. |
| UX-7 | Loading, validation, cooldown, conflict, success, suspended, and no-season states designed. |
| UX-8 | Responsive from 360 px; no horizontal page scroll. |
| UX-9 | Keyboard-operable edit path; Escape closes; Ctrl/Cmd+Enter commits; visible focus. |
| UX-10 | Matrix rain pauses when the tab is hidden; no external assets or network calls. |

## 8. Data and privacy

Stored: usernames, scrypt password hashes, sessions, seasons, sentences, revisions, reports,
moderation actions, settings, audit entries. Not stored: emails, IP addresses, analytics,
device fingerprints. Everything stays in `data/internet-echo.db` on the local machine.

## 9. Acceptance criteria (verified)

| Area | Criterion | Evidence |
| --- | --- | --- |
| Auth | Guest cannot mutate; member can; admin guard holds | Integration + browser tests |
| Edits | Replace, insert, delete all succeed; invalid inputs rejected | 10 echo integration tests |
| Bounds | 1-word floor and 50-word ceiling enforced | Integration tests |
| Cooldown | Second immediate edit gets 429; admin change applies | Integration test |
| Concurrency | 10 simultaneous edits → exactly one winner, nine 409s | Integration test |
| Realtime | Browser updates without reload after another client's edit | Browser UI flow |
| Persistence | Sentence/session survive restart; expired season closes on boot | Integration tests |
| Seasons | One active; auto-close; archive immutability; manual restart only | Integration + manual |
| Moderation | Report → resolve; suspend/ban/lift; filtered word rejection | 8 moderation tests |
| Audit | Direct edit/revert/config actions recorded with reasons | Integration tests |
| UI | 16 pages, 0 overflow, 0 console errors; dark/light/mobile captured | Screenshot sweep |
| Accessibility | Keyboard editor flow, Escape, Ctrl+Enter, focus styles | Browser UI flow + manual |

## 10. Constraints and assumptions

- Localhost only; the server refuses non-loopback binds.
- Single Node process and a single SQLite file; WAL mode.
- Node 24+ required for built-in `node:sqlite`.
- No email: account recovery is intentionally absent.
- Session cookie is not `Secure` because local HTTP is the delivery mode.
- Demo data may exist in the delivered database; `npm run db:reset` starts clean.
- "Word" means a maximal run of ASCII letters; punctuation is invalid input, not stripped.
