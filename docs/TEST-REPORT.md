# Test Report — Internet Echo #160

**Run date:** 2026-11-26 (Asia/Bangkok, UTC+07) · **Environment:** Windows, local loopback
**App URL:** http://localhost:8787 · **Database:** `data/internet-echo.db`
**Final delivered sentence:** `A SHARED SENTENCE CONNECTS EVERY VOICE TOGETHER` (v14)

All results below come from commands actually executed in this workspace. Nothing is a
predicted or invented result. Evidence artifacts are under `docs/evidence/`.

## 1. Environment

| Item | Value |
| --- | --- |
| Node.js | `v24.17.0` |
| npm | `11.13.0` |
| Python (unused at runtime) | `3.14.4` |
| git | `2.56.0.windows.3` |
| SQLite (via `node:sqlite`) | `3.53.0` |
| Browser automation | Headless Chrome via DevTools Protocol |
| Vitest | `5.1.2` |
| React / React Router / Vite | `18.3.1` / `7.18.7` / `6.4.6` |
| Express / ws | `4.22.3` / `8.23.0` |
| Dependency audit | **0 vulnerabilities** (`npm audit`, prod and full tree) |

## 2. Static checks and build

| Command | Result | Detail |
| --- | --- | --- |
| `npm run typecheck` | **PASS** | Server and client, no TypeScript errors |
| `npm run build` | **PASS** | 79 client modules; JS 293.63 kB (87.11 kB gzip), CSS 62.35 kB (11.76 kB gzip); server `tsc` clean |
| `npm audit` | **PASS** | 0 vulnerabilities across production and dev dependencies |
| `npm run dev` | **PASS** | Vite on `:5173`, API on `:8787`, `/api` proxy 200, WebSocket `hello` through proxy (season 1, v12) |

## 3. Automated test suite

Command: `npm test` · Result: **69/69 passed in 8 files** (≈13.6 s, Vitest 5.1.2)

| File | Tests | Focus |
| --- | ---: | --- |
| `server/tests/unit/tokens.test.ts` | 24 | word validation, sentence parsing, ops, bounds, cooldown math |
| `server/tests/unit/passwords.test.ts` | 3 | scrypt hash, wrong password, malformed hashes |
| `server/tests/integration/auth.test.ts` | 10 | guest/member/admin, cookies, rate limit, session expiry, forced password rotation |
| `server/tests/integration/echo.test.ts` | 10 | three operations, history, 409 conflict, 10-way concurrency, cooldown, invalid inputs, 1/50 bounds, filter bypass audit, pagination, WebSocket |
| `server/tests/integration/season.test.ts` | 5 | creation, single-active guard, validation, auto-close/archive, fresh restart |
| `server/tests/integration/moderation.test.ts` | 8 | reports/resolve, filter, revert, suspend/expiry, role guards, ban/lift, cooldown config, audit completeness |
| `server/tests/integration/security.test.ts` | 7 | headers, CSRF origin, injection-shaped input, forged session, self-moderation, WS origin, suspended-admin guard |
| `server/tests/integration/persistence.test.ts` | 2 | restart persistence + session survival; expired season closes on startup |

Notable verified behaviors:

- 10 simultaneous edits at the same `baseVersion` → **exactly 1 accepted, 9 conflicts**, version +1 only.
- Invalid edit does **not** consume cooldown; the next valid edit succeeds.
- `409 VERSION_CONFLICT` includes the latest words/version.
- Deleting the last word and inserting a 51st word are rejected atomically.
- Season close survives process restart and closes on boot.
- Banned user sessions are revoked; suspended users can read but not edit/report.
- Admin direct edits/reverts are audited; archived content stays read-only.
- Suspended accounts promoted to admin are still blocked from admin endpoints.

## 4. Live API smoke

Command: `npm run smoke` against the running server.

| Run | Result | Detail |
| --- | --- | --- |
| Initial seeding run | **12/12 PASS** | health, admin login, season create, member register, replace, admin insert, admin replace, report, state, history, overview |
| Final idempotent re-run | **6/6 PASS** | health, login, existing season, sentence, history, overview (seed steps intentionally skipped) |

## 5. Browser UI interaction flow

Command: `npm run qa:flow` (headless Chrome + CDP, real server, real session cookies).

Result: **17/17 PASS**, **0 console/runtime errors**.

| Check | Result |
| --- | --- |
| Guest `/admin` redirects to `/login` | PASS |
| Admin login through the real form reaches `/admin` | PASS |
| Admin sidebar renders | PASS |
| Authenticated home state is correct | PASS |
| Theme toggle flips and persists to `localStorage` | PASS |
| Motion preset applies and persists | PASS |
| Editor opens in Replace mode with the selected word prefilled | PASS |
| Escape dismisses the editor | PASS |
| Ctrl+Enter commits the edit | PASS |
| Home renders the new word | PASS |
| A second API client's edit is accepted | PASS |
| Browser receives the live WebSocket update without reload | PASS |
| No horizontal overflow after edits | PASS |
| History shows new revisions and admin badges | PASS |
| History shows revert and report controls | PASS |
| Browser reconnects and resyncs after a forced WebSocket drop | PASS |
| Mobile navigation drawer opens | PASS |

Evidence: `docs/evidence/ui-flow-report.json`, `docs/evidence/home-after-ui-edit.png`,
`docs/evidence/home-mobile-menu.png`.

## 6. Screenshot and layout sweep

Command: `npm run qa:ui` (16 authenticated pages, dark/light/mobile).

| Metric | Result |
| --- | --- |
| Pages captured | **16** |
| Horizontal overflow failures | **0** |
| Console/runtime errors | **0** |
| Network requests observed | 141 |
| External (non-localhost) requests | **0** |

Pages: home dark, home light, history, archive, season record, desktop editor, mobile home,
mobile editor, admin overview, users, reports, seasons, audit, config, login, register.

Evidence: `docs/evidence/ui-qa-report.json` and `docs/evidence/*.png`.

## 7. Contrast checks (WCAG AA target ≥ 4.5:1 for normal text)

| Pair | Ratio |
| --- | ---: |
| Dark strong text on background | 18.83:1 |
| Dark body text on background | 12.75:1 |
| Dark muted text on background | 6.35:1 |
| Dark neon green on background | 15.33:1 |
| Light strong text on background | 15.25:1 |
| Light body text on background | 9.76:1 |
| Light muted text on background | 4.79:1 |
| Light green on background | 5.28:1 |
| Light primary button label | 4.87:1 |
| Dark primary button label | 15.56:1 |

All sampled text pairs meet AA for normal text.

## 8. Persistence and lifecycle

| Scenario | Result | Evidence |
| --- | --- | --- |
| Sentence, revisions, users, sessions survive restart | **PASS** | `persistence.test.ts` |
| Expired season closes on startup after restart | **PASS** | `persistence.test.ts` |
| Session rows expire server-side | **PASS** | `auth.test.ts` |
| Season auto-close archives final sentence and revision count | **PASS** | `season.test.ts` |
| Archive cannot receive new edits | **PASS** | `season.test.ts` |
| Admin direct edit / revert appended as new revisions | **PASS** | `moderation.test.ts` |
| `npm run db:reset` removes DB/WAL/SHM files | **PASS** | temp-path run, files gone |
| Non-loopback host refused | **PASS** | `loadConfig({HOST:'0.0.0.0'})` throws |

## 9. Issues found during development and fixed

| Issue | Fix | Verified by |
| --- | --- | --- |
| Server started with cwd=`server/`, missing root `.env` and wrong DB path | Anchor cwd to repo root in `server/src/index.ts` | live startup + persistence |
| WebSocket `hello` could be missed by test client attaching handler after open | Attach listener before open in test helper | WS integration test |
| Admin insert revision displayed as `− → WORD` | Infer add/remove/replace from old/new fields | browser history sweep |
| Admin saw a misleading cooldown lock | Dedicated admin “COOLDOWN BYPASSED” meter | home screenshots |
| Admin layout had two `h1` elements | Sidebar title changed to non-heading | screenshot heading audit |
| Suspended user promoted to admin retained admin access | Status check added to `requireAdmin` | security integration test |
| Editor kept the previous target's word when index changed | Prefill effect keyed to mode + target index | UI flow |
| Revert button appeared for the current version | Hidden when `revision.version === currentVersion` | history screenshot |

## 10. Residual risks / not covered

- Full browser reconnect after a **server kill and restart in the same tab** was not automated;
  client exponential backoff and backend snapshot resync are implemented and separately tested.
- No formal WCAG audit, screen-reader session, or third-party accessibility certification.
- Visual regression is screenshot-based, not pixel-diff automated.
- No load test beyond 10 concurrent edits; the product is a single local instance.
- No HTTPS/TLS, so the session cookie is intentionally not `Secure` on loopback HTTP.

## 11. Reproduction

```bash
npm install
npm run typecheck
npm test
npm run build
npm start            # keep running in one terminal

# in another terminal
npm run smoke
npm run qa:flow
npm run qa:ui
```

The UI QA scripts require Chrome or Edge installed and the server on port 8787. They write
fresh evidence into `docs/evidence/`.
