# Verification Report

**Change**: `forge-accounts-remote-ready`
**Verified at**: `2026-12-10 10:07`
**Iteration**: `1`
**Verifier**: `parent (opsx-verify) with superspec.verifier evidence`

---

## 1. Structural Validation (`openspec validate forge-accounts-remote-ready`)

- [x] The command passes for this change

**Result**:

```text
Change 'forge-accounts-remote-ready' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked (11 ticked, 0 open; `grep -c '\[x\]'` = 11, `'\[ \]'` = 0)

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: none in this change (not applicable)
- [x] RENAMED: none in this change (not applicable)

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| Connections | MODIFIED | Pass | `packages/forge/src/services/forge-connections.ts:50-54` (publish only when `add` inserted); `store/connection-repository.ts:32-47` |
| Stored scope report | ADDED | Pass | `services/scope-check.ts:80-98` (store after ok report only); `store/connection-repository.ts:48-55`; `domain/scope-report.ts:4-7` (no token field); `store/schema.ts:43-52` (columns + null-pair check) |
| Listing connections with scope state | ADDED | Pass | `forge-connections.ts:41` (`repo.list()` only); `connection-repository.ts:64-72` single select |
| Check all connections | ADDED | Pass | `scope-check.ts:21,104-115`; `services/pool.ts:2-18` |
| Connection change event | ADDED | Pass | `services/connection-event.ts:6-18`; `scope-check.ts:83` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test (21 scenarios; independent verifier mapped each to an asserting test)
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` (typecheck, lint, format:check, test, build), cwd `/Users/naicoi/Projects/oss/livespec.forge-accounts-remote-ready`
**Result**: final run exit 0, 3285 pass, 0 fail (385 files). Also `bun test` x3: 3285 pass, 0 fail each; verifier's `bun test packages/forge tests/web`: 680 pass, 0 fail. The first `bun run check` of this step reported 1 unnamed failing test (3252 pass, 1 fail, `(unnamed)` 433 ms) that did not reproduce in four later full runs; see WARNING W6.

| Scenario | Test |
|---|---|
| Connect a discovered account; Connect twice; Unknown reference; Connect publishes | `packages/forge/src/services/forge-connections.test.ts` (same names) |
| Connection survives a restart | `tests/web/composition/compose.test.ts:417` |
| Report survives a restart | `tests/web/composition/compose.test.ts:436` |
| Check stores the report; Newer report replaces the older; Failed check keeps the last report; Unknown connection | `services/scope-check.test.ts` (same names) |
| Stored report holds no token | `store/connection-repository.test.ts` "a real scope check leaves the token in no column"; `scope-check.test.ts` |
| List returns the last reports; Never checked; Listing calls no forge | `forge-connections.test.ts` (same names) |
| Bounded concurrency; One failure does not stop the others; Empty list | `scope-check.test.ts` (same names) |
| Stored report publishes; Check all publishes per report; Failed check publishes nothing; Failing handler | `scope-check.test.ts` (same names) |

The "one store query" clause of "Listing connections" is covered by code reading only (single select).

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code, with the drifts below
- [x] Contracts in plan.md, with the Contract deviations in apply.md, match the code

**Drift warnings** (non-blocking):

- W1: `CheckOutcome.result` is `Awaited<Async<ScopeReport, ForgeErrorCode>>` (`scope-check.ts:25`), plan says `Result<...>`; recorded in apply.md "Contract deviations".
- W2: `design.md` says unexpected throws propagate; code converts a throw into an `unavailable` outcome (tested).
- W3: plan says `ScopeReport` is re-exported from `scope-check.ts`; it is exported from `index.ts` via `domain/scope-report.ts` only (public API unchanged).
- W4: in-flight count is measured at `githubScopes.read`, not at `gh.calls`; plan wording differs, same bound.

All other Contracts entries (`ConnectionScope`, `ListedConnection`, repository `add`/`saveReport`/`list`, `SCOPE_CHECK_CONCURRENCY`, `checkAll`, both deps lists, migration `202612160000_forge_add_scope_report`) match the code.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty before this file)

**Commit range**: `61ad13a..8c9cf80`

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: no CRITICAL issues; fresh `bun run check` green; warnings W1-W6 below
- [ ] FAIL

### Issues

**CRITICAL**: none.

**WARNING**
- W2: update `design.md` Decisions ("checkAll") to say a thrown error of one item becomes an `unavailable` outcome.
- W1/W3: align `plan.md` Contracts (`CheckOutcome.result` type; `ScopeReport` re-export) with the code, or leave as recorded in apply.md.
- W6: one full run of `bun test` inside the first `bun run check` showed 1 unnamed failing test, not reproduced in 4 later full runs (3285 pass each). Likely the known flaky #112 (`github-scopes` closed-port test), unconfirmed because the output named no test. Re-run once more in CI before merge.

**SUGGESTION**
- W4: make the concurrency test count peak in flight without the 5 ms ticks.
- Add a Kysely query-count test for "one store query" in `list`.

**Next step**:

Run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`.
