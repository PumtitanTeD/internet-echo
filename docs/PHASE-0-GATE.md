# Phase 0 Gate — Specification and Repository Prep

> **Historic record (superseded).** The owner later supplied
> `MASTER_PROMPT_ONE_SHOT_EN.md`, authorizing a complete one-shot build without phase gates.
> This document is retained as the Phase 0 audit trail. Delivered state is tracked in
> `agenda.md` (not included in this repository) and [TEST-REPORT.md](TEST-REPORT.md).

**Project:** Internet Echo #160 · **Owner:** project owner
**Gate date:** 2026-11-26 (Asia/Bangkok) · **Status:** AWAITING OWNER APPROVAL
**Repository state:** documentation only — no application code, no dependencies, no database,
no server started, nothing deployed.

---

## 1. Objective and scope

Phase 0 had to inspect the repository, confirm requirements, interpret the editing rules,
propose the stack and local operating model, and create the documentation and agenda that
later phases build against. It deliberately produced **no runtime code**.

Phase 0 is complete as a deliverable set; it is not "passed" until the owner approves the
decisions in [DECISIONS.md](DECISIONS.md) using the checklist in §9.

## 2. Repository inspection

| Item | Finding |
| --- | --- |
| Workspace | (local workspace) |
| Initial contents | **empty** — 0 files, 0 directories |
| Git | not a repository at inspection time; initialized at the end of Phase 0 |
| Existing code to preserve | none |
| Sibling project convention | `docs/` with decision log, test plan, phase handoffs (adopted; no code copied) |
| Source inputs | `spec.json` (project #160) and `agenda.md` (not included in this repository) |

The workspace started clean, so there was no legacy behavior to reverse-engineer and no risk
of overwriting prior work.

## 3. Environment verification (commands actually run)

| Check | Command | Result |
| --- | --- | --- |
| Node.js | `node --version` | `v24.17.0` |
| npm | `npm --version` | `11.13.0` |
| git | `git --version` | `2.56.0.windows.3` |
| pnpm | `pnpm --version` | not installed (not required; npm is used) |
| sqlite3 CLI | `sqlite3 --version` | not installed (not required) |
| Built-in SQLite | `node -e` with `node:sqlite` | **PASS** — create/insert/select round-trip |
| SQLite engine | `select sqlite_version()` | `3.53.0` |
| Partial unique index | in-memory test | **PASS** — second active row rejected |
| npm registry | `npm ping` | **PONG 433 ms** — installs possible in Phase 1 |
| Timezone | `Get-TimeZone` | `SE Asia Standard Time` (UTC+7) |
| Python | `python --version` | `3.14.4` (available; not planned for runtime) |

No blocking environment issue was found.

## 4. Deliverables

| Artifact | Purpose |
| --- | --- |
| [README.md](../README.md) | Product overview, roles, scope, stack, ports, status |
| [.env.example](../.env.example) | Documented local configuration (placeholders only) |
| [.gitignore](../.gitignore) | Excludes secrets, database, builds, evidence logs |
| `agenda.md` (not included) | Phase plan, gates, hard constraints |
| [docs/REQUIREMENTS.md](REQUIREMENTS.md) | 63 requirements, spec traceability, ambiguities |
| [docs/DECISIONS.md](DECISIONS.md) | Twelve proposed decisions with alternatives and consequences |
| [docs/ARCHITECTURE.md](ARCHITECTURE.md) | Schema, edit transaction, API/WS contracts, security, UI architecture |
| [docs/TEST-PLAN.md](TEST-PLAN.md) | Test matrix per phase and evidence rules |
| [docs/PHASE-0-GATE.md](PHASE-0-GATE.md) | This evidence and approval record |

## 5. Requirement coverage

- **63** requirement rows total: **44** sourced directly from the approved spec/brief (A),
  **19** proposed technical interpretations (P) that need owner approval.
- Every top-level `spec.json` key is mapped in the source-traceability table in
  [REQUIREMENTS.md](REQUIREMENTS.md).
- Every requirement is assigned to a phase (1–7); no requirement is unowned.
- Explicit out-of-scope list prevents silent scope growth (deployment, email, OAuth,
  multiple sentences, analytics, punctuation-aware tokenization).

## 6. Proposed interpretation of the core rules

| Question | Proposal |
| --- | --- |
| Alphabet | ASCII `A–Z` only; lowercase input accepted and normalized to uppercase |
| Tokenization | single spaces; punctuation/digits/emoji rejected, never stripped |
| Length | 1–50 words after each operation; delete blocked at 1 word |
| Operations | replace `0…n-1`, insert `0…n`, delete `0…n-1`; one word per edit |
| Concurrency | client sends `baseVersion`; `BEGIN IMMEDIATE` + version check; first commit wins |
| Conflict | `409` with current words/version; the stale intent is shown, never silently applied |
| Cooldown | 300 s default, per user, server-enforced, only successful edits count |
| History | append-only revision per accepted edit; revision 0 is the starting sentence |
| Season | one active; admin-defined sentence + duration; auto-close, archive, admin-only restart |
| Admin edits | bypass cooldown/filter, but every action is a revision **and** an audit entry |

## 7. Gate checks executed

| ID | Check | Result |
| --- | --- | --- |
| P0-1 | Repository inspected and baseline recorded | **PASS** — empty workspace |
| P0-2 | Toolchain verified (Node, npm, git, `node:sqlite`) | **PASS** — see §3 |
| P0-3 | Requirements traced to `spec.json` keys and phases | **PASS** — 63 rows, all keys mapped |
| P0-4 | All required documents exist; relative Markdown links resolve | **PASS** — 0 broken links |
| P0-5 | No application code, dependencies, or database present | **PASS** — docs/config only |
| P0-6 | Decisions and open questions presented for owner | **PASS** — D-01 … D-12 documented |
| P0-7 | No deployment, tunneling, paid service, or external data collection | **PASS** — none performed |

Verification commands were run in this workspace; the file inventory, link resolution, and
"no code artifacts" scan are reproducible by re-running the Phase 0 checks. Exact command
outputs are summarized above rather than pasted in full.

## 8. Decisions requiring approval

All twelve were **Proposed** at Gate 0 and are now **Implemented** (see
[DECISIONS.md](DECISIONS.md)). The full rationale follows; these are the ones that most
affect behavior:

| ID | Decision (proposed default) |
| --- | --- |
| D-01 | React 18 + TS + Vite; Node 24 + Express + `ws`; built-in `node:sqlite`; npm workspaces |
| D-02 | Uppercase canonical words; reject (not strip) punctuation; 1–32 letters per word |
| D-03 | Optimistic CAS on `baseVersion`; `409` conflict returns current sentence |
| D-04 | **Admins bypass cooldown and word filter**, but every admin edit/revert is audited |
| D-05 | scrypt passwords; opaque server-side sessions in HttpOnly SameSite=Lax cookie |
| D-06 | Seasons 60 s–30 days; ≤10 s auto-close latency; no overlapping/auto-started seasons |
| D-07 | **Suspended members can log in and read** but not edit/report; banned cannot log in |
| D-08 | Reports admin-only; **reported revisions stay public** until an admin acts |
| D-09 | Full-snapshot WebSocket broadcasts with version-based resync |
| D-10 | Dev UI `127.0.0.1:5173`, API/WS `127.0.0.1:8787`; production-style run on `:8787` |
| D-11 | Dark/light themes; motion Full/Balanced/Reduced/Off; local assets only |
| D-12 | First admin seeded from `.env`; missing credentials refuse boot; forced password change |

D-04, D-07, and D-08 are product-visible and should be read in full before approving.

## 9. Owner approval checklist

- [ ] Stack and dependency footprint (D-01) are acceptable.
- [ ] Token model and validation (D-02) match the intended product.
- [ ] Conflict behavior (D-03) is acceptable for simultaneous editors.
- [ ] Admin bypass scope and audit requirement (D-04) are acceptable.
- [ ] Auth/session design (D-05) and the absence of password recovery are acceptable.
- [ ] Season duration bounds and auto-close behavior (D-06) are acceptable.
- [ ] Suspension vs ban semantics (D-07) are acceptable.
- [ ] Report visibility (D-08) is acceptable.
- [ ] Real-time protocol (D-09) is acceptable.
- [ ] Ports and local run model (D-10) are acceptable.
- [ ] Theme/motion direction and local-asset policy (D-11) are acceptable.
- [ ] Admin bootstrap (D-12) is acceptable.
- [ ] Phase 1 scope in the original agenda may begin.

**To approve:** reply "Approve Gate 0" (optionally listing any decision to change).
**To request changes:** name the decision ID and the required change; the documents will be
updated and re-submitted before any code is written.

## 10. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| `node:sqlite` is a newer Node API | API churn on future Node upgrades | isolated in `server/src/db`; fallback to `better-sqlite3` is a contained change |
| Concurrency edge cases | lost or duplicated edits | `BEGIN IMMEDIATE` + version CAS + 10-way concurrent test (E2-11) |
| Client clock skew | misleading cooldown countdown | server returns `serverTime`; client offsets its display |
| Season close race | edit lands after expiry | all writes resolve the active season inside the transaction |
| Admin bypass abuse | unauthorized content changes | mandatory audit, reason field, immutable history, no closed-season edits |
| Visual effects hurt performance/a11y | unusable on low-end devices | DPR cap, pause on hidden tab, Reduced/Off presets, reduced-motion default |
| Scope creep toward deployment | violates brief | hard constraints in AGENDA and out-of-scope list; gates require approval |
| Manual visual QA is subjective | inconsistent polish | fixed Phase 6 checklist and screenshots for evidence |

## 11. Explicitly not done in Phase 0

- No `npm install`, no `package.json`, no framework scaffolding.
- No server process, database file, migration, or API endpoint.
- No UI components, animations, or assets.
- No deployment, tunnel, external service, or data collection.
- No phase beyond 0 was started.

## 12. Next phase (only after approval)

Phase 1 — Foundation: npm workspaces, TypeScript configs, Express + `ws` boot on `:8787`,
Vite dev on `:5173`, SQLite schema/migrations/seed, `/api/health` and empty `/api/state`,
smoke tests, restart persistence, and updated quickstart documentation. Gate 1 will require
captured test output, not claims.

---

**Gate 0 decision: ☐ Approved  ☐ Approved with changes (list D-IDs)  ☐ Rejected**
**Owner signature / date:** ____________________________
