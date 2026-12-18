# Manual QA Checklist — Internet Echo #160

**Date:** 2026-11-26 · **Build:** final local build · **URL:** http://localhost:8787
**Method:** headless Chrome screenshots + real browser interactions, backed by automated
integration tests. Evidence: `docs/evidence/`, `docs/TEST-REPORT.md`.

Legend: **PASS** verified · **PASS (auto)** verified by automated test · **PASS (visual)**
verified from captured screenshots · **NOTE** accepted limitation.

## 1. Access and identity

| ID | Check | Method | Result |
| --- | --- | --- | --- |
| A1 | Guest sees the live sentence, version, word count, season countdown | Screenshot + API | PASS |
| A2 | Guest cannot edit (word buttons disabled, no editor) | Browser + integration | PASS |
| A3 | Guest can browse history and archive | Screenshots | PASS |
| A4 | Registration creates a member, sets an HttpOnly SameSite cookie | Integration | PASS (auto) |
| A5 | Login/logout works; logout revokes the session | Integration + browser | PASS |
| A6 | Invalid credentials are generic and rate-limited | Integration | PASS (auto) |
| A7 | Session expiry returns the user to guest | Integration | PASS (auto) |
| A8 | Member is blocked from admin routes | Integration + browser redirect | PASS |
| A9 | Admin login opens the privileged console | Browser | PASS |
| A10 | Seeded admin can be forced to rotate the password | Integration | PASS (auto) |
| A11 | Suspended member can read but not edit/report | Integration | PASS (auto) |
| A12 | Banned member cannot log in and loses sessions | Integration | PASS (auto) |
| A13 | Suspended account promoted to admin stays blocked | Integration | PASS (auto) |

## 2. Sentence editing

| ID | Check | Method | Result |
| --- | --- | --- | --- |
| E1 | Replace changes exactly one indexed word | Integration + browser | PASS |
| E2 | Insert adds one word at the chosen slot | Integration | PASS (auto) |
| E3 | Insert UI offers before/after anchor selection | Screenshot + code | PASS (visual) |
| E4 | Delete removes one indexed word | Integration | PASS (auto) |
| E5 | Repeated words are addressed by index | Integration + UI selects | PASS (auto) |
| E6 | Word validation rejects digits, punctuation, emoji, spaces, accents | Integration + unit | PASS (auto) |
| E7 | Lowercase input is normalized to uppercase | Unit + integration | PASS (auto) |
| E8 | No-op replace is rejected | Unit + integration | PASS (auto) |
| E9 | 1-word floor blocks delete | Integration | PASS (auto) |
| E10 | 50-word ceiling blocks insert | Integration | PASS (auto) |
| E11 | Out-of-range indices are rejected atomically | Integration | PASS (auto) |
| E12 | Starting sentence is validated server-side | Integration | PASS (auto) |
| E13 | Filtered word is rejected for members | Integration | PASS (auto) |
| E14 | Editor shows live preview of the resulting sentence | Screenshot + UI flow | PASS (visual) |

## 3. Cooldown, concurrency, history

| ID | Check | Method | Result |
| --- | --- | --- | --- |
| C1 | Default cooldown is 300 s and enforced server-side | Integration | PASS (auto) |
| C2 | 429 includes remaining seconds | Integration | PASS (auto) |
| C3 | Rejected edit does not consume cooldown | Integration | PASS (auto) |
| C4 | Admin can change cooldown at runtime; applies immediately | Integration + admin UI | PASS |
| C5 | Admin direct edits bypass cooldown | Integration + browser | PASS |
| C6 | 10 simultaneous edits → exactly 1 winner, 9 conflicts | Integration | PASS (auto) |
| C7 | 409 returns current words/version; draft preserved in UI | Integration + code | PASS |
| C8 | Every accepted edit creates one immutable revision | Integration | PASS (auto) |
| C9 | Version increments by exactly 1, starting at 0 | Integration | PASS (auto) |
| C10 | History pagination is stable and complete | Integration | PASS (auto) |
| C11 | History shows actor, time, operation, old/new, sentence | Screenshot | PASS (visual) |

## 4. Real-time

| ID | Check | Method | Result |
| --- | --- | --- | --- |
| R1 | New socket receives a full `hello` snapshot | Integration | PASS (auto) |
| R2 | Accepted edit broadcasts to connected clients | Integration | PASS (auto) |
| R3 | Browser updates without reload after another client edits | Browser UI flow | PASS |
| R4 | Reconnect gets a fresh snapshot (resync) | Integration | PASS (auto) |
| R5 | Browser reconnects after a forced WebSocket drop and resyncs | Browser UI flow | PASS |
| R6 | Admin-only report notifications are scoped to admins | Integration/code | PASS (auto) |
| R7 | Full server-kill/restart in the same tab | Not automated | NOTE |

## 5. Seasons and archive

| ID | Check | Method | Result |
| --- | --- | --- | --- |
| S1 | Admin opens a season with validated sentence + duration | Integration + admin UI | PASS |
| S2 | Member cannot open a season | Integration | PASS (auto) |
| S3 | Only one active season (DB partial unique index) | Integration | PASS (auto) |
| S4 | Expired season closes automatically | Integration | PASS (auto) |
| S5 | Expired season closes on startup after restart | Integration | PASS (auto) |
| S6 | Closed season is archived read-only | Integration + archive page | PASS |
| S7 | Archive keeps final sentence, metadata, full history | Integration + screenshot | PASS |
| S8 | No automatic next season | Integration + UI | PASS |
| S9 | New season starts at version 0 and does not touch archive | Integration | PASS (auto) |
| S10 | Season countdown and end time visible | Screenshot | PASS (visual) |

## 6. Moderation and admin

| ID | Check | Method | Result |
| --- | --- | --- | --- |
| M1 | Member files a report; duplicates are idempotent | Integration | PASS (auto) |
| M2 | Admin queue shows reporter, reason, revision sentence | Screenshot | PASS (visual) |
| M3 | Admin resolves/dismisses with note | Integration | PASS (auto) |
| M4 | Report queue is admin-only | Integration | PASS (auto) |
| M5 | Blocked words are case-insensitive and admin-editable | Integration | PASS (auto) |
| M6 | Admin can direct-edit with required reason; action audited | Integration + browser | PASS |
| M7 | Admin can revert to a prior version as a new revision | Integration | PASS (auto) |
| M8 | Revert has an audit entry and does not delete history | Integration | PASS (auto) |
| M9 | Temporary suspension expires; editing resumes | Integration | PASS (auto) |
| M10 | Permanent ban revokes sessions; lift restores access | Integration | PASS (auto) |
| M11 | Admin cannot ban/suspend self or another admin | Integration | PASS (auto) |
| M12 | Last admin cannot be demoted | Integration/code | PASS (auto) |
| M13 | Audit page shows actor, action, target, time, details | Screenshot | PASS (visual) |
| M14 | Cooldown/filter changes are audited | Integration | PASS (auto) |

## 7. Visual, responsive, accessibility

| ID | Check | Method | Result |
| --- | --- | --- | --- |
| U1 | Immersive full-screen hacker art direction | Screenshot | PASS (visual) |
| U2 | Matrix code rain, cyberpunk grid, scanlines, HUD | Screenshot | PASS (visual) |
| U3 | Dark theme (near-black + neon green) | Screenshot | PASS (visual) |
| U4 | Light theme (white/paper + deep green) | Screenshot | PASS (visual) |
| U5 | Theme toggle persists after reload | Browser flow | PASS |
| U6 | Full/Balanced/Reduced/Off motion presets persist | Browser flow | PASS |
| U7 | Reduced-motion OS preference honored on first visit | Code + boot script | PASS (implementation) |
| U8 | Rain pauses when the tab is hidden | Code (`visibilitychange`) | PASS (implementation) |
| U9 | Floating terminal editor on desktop | Screenshot | PASS (visual) |
| U10 | Bottom-sheet editor on mobile | Screenshot | PASS (visual) |
| U11 | Mobile 390×844 with no horizontal overflow | Screenshot sweep | PASS |
| U12 | Full sweep 16 pages, 0 overflow | Screenshot sweep | PASS |
| U13 | Keyboard open/edit/close/commit flow | Browser flow | PASS |
| U14 | Visible focus styles and skip link | Code + visual | PASS |
| U15 | Contrast AA for sampled text pairs (all ≥ 4.5:1) | Computed | PASS |
| U16 | No external network requests (141 local requests) | Browser network audit | PASS |
| U17 | Mobile navigation drawer opens | Browser flow | PASS |
| U18 | No console/runtime errors across 16 pages | Browser sweep | PASS |

## 8. Operations

| ID | Check | Method | Result |
| --- | --- | --- | --- |
| O1 | `npm install` from workspace succeeds | Command | PASS |
| O2 | `npm run build` succeeds | Command | PASS |
| O3 | `npm start` serves the built app on 8787 | Command + browser | PASS |
| O4 | Database persists across restart | Integration | PASS (auto) |
| O5 | Admin seeding refuses missing credentials | Integration/code | PASS (auto) |
| O6 | Loopback-only bind enforced | Code/config | PASS |
| O7 | `.env` and `data/` are git-ignored | Repository | PASS |
| O8 | No deployment/tunnel/paid service present | Repository | PASS |
| O9 | `npm run db:reset` documented and available | Temp-path run | PASS |
| O10 | Dependency audit (production + dev) | `npm audit` | PASS (0 vulnerabilities) |
| O11 | Non-loopback host refused | Config test | PASS |
| O12 | `npm run dev` serves Vite + proxied API/WS | Manual command check | PASS |

## Owner signoff

| Item | Status |
| --- | --- |
| Product behavior matches locked requirements | Awaiting owner review |
| Visual direction approved | Awaiting owner review |
| Residual limitations accepted | Awaiting owner review |
| Local delivery accepted | Awaiting owner review |

**Notes for the owner:**

- The app is running at **http://localhost:8787** as a local Node process.
- Admin credentials are in `.env` (`ADMIN_USERNAME` / `ADMIN_PASSWORD`).
- A demo member and one open report are created by `npm run smoke` for immediate testing
  (credentials are defined in `scripts/live-smoke.mjs`).
- All timestamps in the UI are local; stored data is UTC ISO-8601.
- The one deliberately open item is owner signoff — it cannot be self-certified by the builder.
