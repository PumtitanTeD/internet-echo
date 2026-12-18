# Test Plan — Internet Echo #160

Status: **executed for the delivered local MVP.** The matrix below remains the reference for
what was tested and how. Actual commands, results, failures fixed, and evidence are recorded in
[TEST-REPORT.md](TEST-REPORT.md) and [QA-CHECKLIST.md](QA-CHECKLIST.md).

Tests use real HTTP, real WebSocket, and the real SQLite engine against a temporary database —
no mocked critical path. Browser checks use headless Chrome via the DevTools Protocol.

## Test layers

| Layer | Tool | Scope |
| --- | --- | --- |
| Unit | Vitest (`server/tests/unit`) | tokens, operations, validators, cooldown math, scrypt helpers |
| Integration | Vitest + real HTTP/WS (`server/tests/integration`) | routes, auth, CAS, seasons, moderation, broadcasts |
| Client build | `tsc --noEmit` + `vite build` | type safety and production build |
| Manual QA | Browser checklist | visual design, responsive, accessibility, motion |
| Clean-install E2E | documented script on empty DB | setup → register → edit → season lifecycle |

Commands (implemented):

```
npm run typecheck        # server + client TypeScript
npm test                 # unit + integration
npm run test:unit
npm run test:integration
npm run smoke            # live API smoke against the running server
npm run qa:flow          # real browser interaction flow
npm run qa:ui            # screenshot + layout + network sweep
npm run build
npm start                # production-style local run
```

## Phase 0 — planning checks (executed)

| ID | Check | Expected |
| --- | --- | --- |
| P0-1 | Workspace inspection | empty baseline recorded |
| P0-2 | Toolchain available | Node 24, npm, git present; `node:sqlite` works |
| P0-3 | Requirements traceability | every `spec.json` key mapped to a requirement/phase |
| P0-4 | Documents present and internally linked | all files exist; all relative links resolve |
| P0-5 | No application code or dependencies | only docs/config files exist |
| P0-6 | Decisions and open questions presented for owner | D-01 … D-12 documented (now Implemented) |

## Phase 1 — Foundation

| ID | Test | Expected |
| --- | --- | --- |
| F1-01 | Boot with empty DB | schema created at `user_version = 1`; admin seeded |
| F1-02 | Boot without admin env | refuses to start with actionable error |
| F1-03 | Restart persistence | user/session rows survive process restart |
| F1-04 | `GET /api/health` | `200` with db check |
| F1-05 | `GET /api/state` with no season | `200`, `season: null`, read-only state |
| F1-06 | Migration re-run | idempotent; no duplicate tables/data |
| F1-07 | Loopback guard | non-loopback `HOST` refused without explicit flag |
| F1-08 | Client build | `vite build` succeeds; server serves `index.html` |

## Phase 2 — Echo engine

| ID | Test | Expected |
| --- | --- | --- |
| E2-01 | Valid replace | version +1, word changed, revision row correct |
| E2-02 | Valid insert at 0 / middle / end | token in right position, version +1 |
| E2-03 | Valid delete | token removed, version +1 |
| E2-04 | Delete last remaining word | `422`, state unchanged |
| E2-05 | Insert beyond 50 words | `422`, state unchanged |
| E2-06 | Replace/insert/delete out-of-range index | `422`, state unchanged |
| E2-07 | Word with digit/punctuation/space/emoji/empty | `422` with field error |
| E2-08 | Lowercase input | accepted, stored uppercase |
| E2-09 | Non-letter unicode word | `422` |
| E2-10 | Stale `baseVersion` | `409 VERSION_CONFLICT` with current words/version |
| E2-11 | 10 concurrent edits, same baseVersion | exactly 1 accepted, 9 conflicts, version +1 only |
| E2-12 | Cooldown active (300 s default) | second immediate edit `429` + retryAfterSeconds |
| E2-13 | Cooldown expiry (clock-free helper / 0 s setting) | edit accepted |
| E2-14 | Rejected edit does not start cooldown | next valid edit accepted |
| E2-15 | Failed transaction is atomic | no orphan revision/state/cooldown change |
| E2-16 | Revision history fields | actor, time, op, old/new, version, sentence snapshots |
| E2-17 | Revision 0 = starting sentence | actor admin, op `create` |

## Phase 3 — Auth and realtime

| ID | Test | Expected |
| --- | --- | --- |
| A3-01 | Register valid | `201`, member role, session cookie set |
| A3-02 | Duplicate username (any case) | `409 USERNAME_TAKEN` |
| A3-03 | Invalid username/password rules | `422` |
| A3-04 | Login wrong password | `401`, generic message, rate-limited after 5 |
| A3-05 | Password hash format | `scrypt$…`, never plaintext |
| A3-06 | Logout | session row deleted, cookie cleared, protected call `401` |
| A3-07 | Guest edit/report | `401` |
| A3-08 | Member admin endpoint | `403` |
| A3-09 | Admin edit allowed | accepted + audit |
| A3-10 | CSRF: cross-origin POST | `403`, no state change |
| A3-11 | WS connect | `hello` with current state |
| A3-12 | WS broadcast on edit | all connected clients receive new version |
| A3-13 | WS reconnect with stale version | snapshot resync applied |
| A3-14 | Two tabs, concurrent edit | one succeeds, other gets conflict and converges |
| A3-15 | Banned user's live session | revoked; WS closed/notice on next privileged send |

## Phase 4 — Seasons and archives

| ID | Test | Expected |
| --- | --- | --- |
| S4-01 | Admin creates season | active, revision 0, broadcast |
| S4-02 | Member creates season | `403` |
| S4-03 | Second active season | `409` (also DB index enforced) |
| S4-04 | Invalid starting sentence / duration | `422` |
| S4-05 | Expiry closes automatically | ticker closes; `season.closed`; state read-only |
| S4-06 | Edit after close | `409 SEASON_CLOSED`, no revision |
| S4-07 | Close survives restart | expired season closed on boot |
| S4-08 | Archive contents | final sentence, all revisions, metadata intact |
| S4-09 | Archived season edit (admin) | `409`, history immutable |
| S4-10 | No active season | `GET /api/state` `200`; edit `409 NO_ACTIVE_SEASON` |
| S4-11 | History pagination | stable cursor, no duplicates/gaps |
| S4-12 | New season independent | fresh version 0, previous archive untouched |

## Phase 5 — Admin and moderation

| ID | Test | Expected |
| --- | --- | --- |
| M5-01 | Member reports revision | `201`; admin notified; duplicate open report idempotent |
| M5-02 | Report reason length limits | `422` |
| M5-03 | Report rate limit | 11th report in an hour `429` |
| M5-04 | Admin resolves/dismisses | status + resolver + note stored |
| M5-05 | Non-admin sees reports | `403` |
| M5-06 | Blocked word rejected for member | `422 BLOCKED_WORD` |
| M5-07 | Blocked word case-insensitive | rejected |
| M5-08 | Admin edits with blocked word | allowed + audited |
| M5-09 | Suspend user | login allowed, edit/report `403`, expiry lifts |
| M5-10 | Ban user | login `403`, sessions revoked, reads as guest |
| M5-11 | Ban/suspend last admin or self | `403 LAST_ADMIN` / self-protected |
| M5-12 | Admin revert | new version equals target content; audit entry; history retained |
| M5-13 | Revert to closed-season version | `409`, no cross-season mutation |
| M5-14 | Cooldown setting change | takes effect immediately; validated range |
| M5-15 | Audit completeness | one entry per privileged action with actor/target/details |
| M5-16 | Audit immutable | no API can edit/delete audit rows |

## Phase 6 — Visual UX (manual, recorded)

| ID | Check | Expected |
| --- | --- | --- |
| U6-01 | Dark theme | near-black + neon green, readable |
| U6-02 | Light theme | white + deep green, readable |
| U6-03 | Theme persistence | reload keeps choice |
| U6-04 | Matrix rain (Full/Balanced) | animates; paused when tab hidden |
| U6-05 | Motion presets | Reduced/Off remove motion; reduced default respected |
| U6-06 | Floating terminal editor | desktop panel; keyboard operable |
| U6-07 | Mobile 360×640 | bottom sheet, no horizontal scroll, tap targets ≥ 44 px |
| U6-08 | Tablet/desktop 768/1440 | layout intact |
| U6-09 | Keyboard-only flow | login → edit → history → admin without mouse |
| U6-10 | Focus visibility / contrast | visible focus; AA contrast for text |
| U6-11 | Canvas cost | idle CPU acceptable; no runaway RAF after route change |
| U6-12 | No external requests | devtools network shows only localhost |

## Phase 7 — Integration and QA

| ID | Test | Expected |
| --- | --- | --- |
| Q7-01 | Clean install on empty data dir | documented steps work verbatim |
| Q7-02 | Fresh DB → first edit → history | full happy path passes |
| Q7-03 | Full season lifecycle | create → edits → expiry → archive → new season |
| Q7-04 | Security regression | Phase 3 + M5 suites green |
| Q7-05 | Concurrency regression | E2-11 green under repeated runs (10×) |
| Q7-06 | Restart matrix | server restart mid-season and mid-archive |
| Q7-07 | Mobile + desktop pass | Phase 6 checklist green |
| Q7-08 | Evidence bundle | commands, outputs, screenshots, PASS/FAIL table |

## Evidence format

Each phase document records for every row:

```
| ID | Command or action | Timestamp (Asia/Bangkok) | Result | Output |
| E2-11 | npm run test:integration -- concurrent | 2026-11-26T18:40+07:00 | PASS | 12 passed (log: tests/evidence/e2-11.log) |
```

Rules:

- A row is PASS only with captured output; "should work" is FAIL.
- Visual rows include screenshots under `docs/evidence/phase-6/`.
- A failing row blocks the gate unless the owner explicitly accepts a documented deviation.
- Test timestamps use the owner's timezone; stored data remains UTC.

## Environment baseline

Recorded at Gate 0: Windows, Node `v24.17.0`, npm `11.13.0`, git `2.56.0`, Python `3.14.4`
(not used at runtime), built-in `node:sqlite` verified. No browser automation installed;
Phase 6/7 visual checks are manual unless the owner approves adding Playwright.
