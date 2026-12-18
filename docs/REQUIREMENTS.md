# Requirements — Internet Echo #160

Status: **implemented and verified** for the local MVP. Source of truth:
`spec.json` (project #160), the owner brief, and `MASTER_PROMPT_ONE_SHOT_EN.md` (one-shot build
authorization). Technical interpretations marked **P** were implemented and are recorded in
[DECISIONS.md](DECISIONS.md); verification evidence is in [TEST-REPORT.md](TEST-REPORT.md).

Legend: **A** = approved in spec / brief · **P** = proposed interpretation, implemented.

## Source traceability

Every key in `spec.json` is accounted for. `project_id` = 160, `name` = Internet Echo,
`status` = planning_local_mvp, and `major_decisions_reserved_for_owner` = true — Phase 0
stopped at a gate and the owner later authorized the complete one-shot build.
`technical_proposals_not_approved` is handled by recording every stack/technical choice in
[DECISIONS.md](DECISIONS.md) as implemented, with alternatives and consequences preserved.

| `spec.json` key | Addressed in |
| --- | --- |
| `product` | §1 Product |
| `access` | §5 Auth and access |
| `editing` | §2 Tokens, §3 Concurrency, §4 Cooldown |
| `season` | §6 Seasons and archives |
| `moderation` | §7 Moderation |
| `ui` | §9 User interface |
| `deployment` | §10 Deployment and operations |
| `technical_proposals_not_approved` | [DECISIONS.md](DECISIONS.md), all entries "Implemented" |
| `major_decisions_reserved_for_owner` | Gate 0 approval block in [PHASE-0-GATE.md](PHASE-0-GATE.md) |

---

## 1. Product

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-P1 | One shared English sentence at a time | A | 2 |
| R-P2 | Purpose is a social experiment / entertainment; no commercial features | A | all |
| R-P3 | Registered users edit one word at a time via Replace, Insert, Delete | A | 2 |
| R-P4 | Guests can view the sentence, history, and archives | A | 3–4 |
| R-P5 | Local-only MVP; public deployment forbidden | A | all |

## 2. Sentence and tokens

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-T1 | Allowed word characters are ASCII letters `A–Z` only (input accepts `a–z`, canonical form is uppercase) | A | 2 |
| R-T2 | Words are space-separated; punctuation, digits, symbols, emoji, and apostrophes are rejected | P | 2 |
| R-T3 | Sentence length is 1–50 words after every operation | A | 2 |
| R-T4 | Single spaces between words; no leading/trailing whitespace; UI may wrap visually | P | 2 |
| R-T5 | Replace changes exactly one token at index `i` in `0…n-1` | A | 2 |
| R-T6 | Insert adds one token at index `i` in `0…n` (append allowed) | A | 2 |
| R-T7 | Delete removes one token at index `i` in `0…n-1`; forbidden when `n = 1` | A | 2 |
| R-T8 | A new word is validated with `^[A-Za-z]+$` server-side before normalization | A | 2 |

## 3. Concurrency and history

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-C1 | Server is authoritative; clients submit the version they observed (`baseVersion`) | A | 2 |
| R-C2 | Atomic compare-and-set: first commit wins; stale commit gets `409` + current state | A | 2 |
| R-C3 | Every accepted edit creates an immutable revision row | A | 2 |
| R-C4 | Revisions record actor, timestamp, operation, old value, new value, version | A | 2 |
| R-C5 | Version numbers increase by exactly 1 within a season; no gaps | P | 2 |
| R-C6 | History is permanent; no deletion or rewriting, including by admins | A | 2, 5 |
| R-C7 | Revision 0 is the admin-authored starting sentence | P | 4 |

## 4. Cooldown

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-D1 | Default cooldown is 300 seconds between accepted edits per user | A | 2 |
| R-D2 | Admin can change the cooldown at runtime | A | 5 |
| R-D3 | Cooldown is enforced server-side; rejected edits return `429` with remaining seconds | P | 2 |
| R-D4 | Failed/rejected edits do not consume the cooldown | P | 2 |
| R-D5 | A cooldown or version change never silently overwrites; client refetches state | P | 2 |

## 5. Auth and access

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-A1 | Username/password registration and login; no email required | A | 3 |
| R-A2 | Passwords stored with a memory-hard hash and per-user salt (scrypt) | P | 3 |
| R-A3 | Sessions are server-side, revocable, HttpOnly, SameSite=Lax | P | 3 |
| R-A4 | Roles: guest (unauthenticated), member, admin | A | 3 |
| R-A5 | Only admins can change roles, ban, configure, or create seasons | A | 3, 5 |
| R-A6 | Initial admin is seeded from environment on first boot only | P | 1 |
| R-A7 | Suspended users can read but not edit/report; banned users cannot log in | P | 5 |

## 6. Seasons and archives

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-S1 | Admin defines the starting sentence and duration | A | 4 |
| R-S2 | Exactly one active season; starting a new one requires the previous to be closed | A | 4 |
| R-S3 | Expired seasons close automatically and become read-only archives | A | 4 |
| R-S4 | Only an admin can open the next season; no auto-restart | A | 4 |
| R-S5 | Archive retains the final sentence, all revisions, and season metadata | A | 4 |
| R-S6 | Auto-close must survive process restart (evaluate on boot and on a ticker) | P | 4 |

## 7. Moderation

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-M1 | Configurable blocked-word filter on submitted words | A | 5 |
| R-M2 | Members can report a revision with a reason | A | 5 |
| R-M3 | Admin review queue: resolve or dismiss with a note | A | 5 |
| R-M4 | Temporary suspension and permanent ban | A | 5 |
| R-M5 | Admin revert-to-version and direct edit, both creating audited revisions | A | 5 |
| R-M6 | Durable audit log for privileged actions and moderation | A | 5 |
| R-M7 | Admin can review activity logs (revisions, reports, audit) | A | 5 |
| R-M8 | Blocked-word filter is case-insensitive, server-side, and admin-managed | P | 5 |

## 8. Real-time

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-W1 | WebSocket broadcasts every accepted edit and season/state change | A | 3 |
| R-W2 | Clients reconnect with backoff and resync from their last seen version | P | 3 |
| R-W3 | Closed/stale season events are broadcast and force a state refresh | P | 4 |

## 9. User interface

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-U1 | Immersive fullscreen hacker/cyberpunk art direction | A | 6 |
| R-U2 | Matrix code rain, cyberpunk grid, terminal effects | A | 6 |
| R-U3 | Dark theme: near-black with neon green; light theme: white with green | A | 6 |
| R-U4 | Theme switch persisted across visits | A | 6 |
| R-U5 | Adjustable motion with Full / Balanced / Reduced / Off presets | P | 6 |
| R-U6 | Floating terminal editor with popup behavior on desktop | A | 6 |
| R-U7 | Responsive layouts, including mobile editor dialog | A | 6 |
| R-U8 | No external fonts, images, or CDNs; all assets local | P | 6 |
| R-U9 | Keyboard-operable controls and visible focus states | P | 6 |

## 10. Deployment and operations

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-O1 | Localhost only, single machine, single instance | A | all |
| R-O2 | No paid services, cloud APIs, or external data collection | A | all |
| R-O3 | Lightweight dependency footprint (no ORM, no UI kit) | A | 1 |
| R-O4 | SQLite persistence survives process restart | P | 1 |
| R-O5 | Documented installation and one-command local run | A | 7 |

---

## Explicitly out of scope

Public hosting, tunnels, TLS certificates, multiple concurrent sentences, multi-language
sentences, punctuation-aware tokenization, email/OAuth/password-reset-by-email, avatars,
profiles beyond username, DMs, notifications, analytics, export to third-party services,
and native mobile apps. Any of these would be a product change requiring owner approval.

## Product decisions as implemented

These were originally proposed defaults in [DECISIONS.md](DECISIONS.md) and were implemented
under the owner's one-shot build authorization. Alternatives remain documented in the decision
log; changing any of them now is a product change:

1. **D-04** — Admins bypass cooldown and blocked-word filter for direct edits/reverts
   (all such actions audited).
2. **D-07** — Suspended users may log in and read, but cannot edit or report; banned users
   cannot log in and lose sessions.
3. **D-08** — Reports are visible only to admins; reported revisions remain public until
   an admin acts.
4. **D-10** — A season must be closed before a new one can be created; no overlapping or
   scheduled seasons in the MVP.

## Ambiguities resolved in implementation

| Question | Implemented resolution |
| --- | --- |
| What counts as a word? | A maximal run of `A–Z`; anything else is invalid input, not a delimiter |
| Is punctuation stripped or rejected? | Rejected with a field error, never silently stripped |
| Case handling | Input normalized to uppercase; uniqueness and filtering case-insensitive |
| Where does version 0 come from? | The admin-created starting sentence is revision 0 |
| Cooldown scope | Per account, across the active season, only successful edits count |
| Can a member undo their own edit? | Only by making a new edit after cooldown; history is append-only |
| Are archived seasons editable? | No, for everyone; admin can only start a new season |
| Can the same username differ by case? | No; usernames are case-insensitive and unique |
| What happens with zero active season? | Read-only "between seasons" state; admin call to action |
