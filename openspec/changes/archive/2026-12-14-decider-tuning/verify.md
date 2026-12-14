# Verification Report

**Change**: `decider-tuning`
**Verified at**: `2026-12-14 10:35`
**Iteration**: `1`
**Verifier**: parent session (checks 1, 2, 6, full test run, spot checks), plus `superspec.verifier` (independent evidence for checks 3–5, collected in this run)

---

## 1. Structural Validation (`openspec validate decider-tuning`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate decider-tuning   (cwd: worktree)  exit 0
Change 'decider-tuning' is valid
14 warnings: "Requirement text is very long (>500 characters)" (style only; living specs carry the same warning)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

`grep -c '^- \[x\]' tasks.md` = 26, `grep -c '^- \[ \]'` = 0. `openspec instructions apply` progress: `{"total":26,"complete":26,"remaining":0}`.

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: none in this change (Not applicable)
- [x] RENAMED: none in this change (Not applicable)

Paths are under `packages/decider-system-one/src/` unless they start with another package or `apps/`.

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| decider-tuning › Tuning in the decider module | ADDED | Pass | `domain/tuning/step.ts:50`; `store/sqlite-store.ts:321` (`commitTuning`, validates, then `saveParameters` at `:332`) |
| › Never tuned automatically | ADDED | Pass | `domain/tuning/types.ts:54-57` (`TunedValue` only cut or margin keys); `domain/tuning/step.ts` |
| › Tier window | ADDED | Pass | `domain/tuning/samples.ts:49` |
| › Effort window per phase segment | ADDED | Pass | `domain/tuning/samples.ts:91` |
| › Minimum window | ADDED | Pass | `domain/tuning/candidate.ts:110-112` |
| › Target mixes | ADDED | Pass | `domain/tuning/targets.ts`; `store/sqlite-store.ts:250-270` |
| › New target clears states | ADDED | Pass | `server/tuning-edits.ts:154-169`; `domain/tuning/eligibility.ts:20` |
| › Tuning policy | ADDED | Pass | `domain/tuning/policy.ts:20`; `store/sqlite-store.ts:277` |
| › Realised mix and band | ADDED | Pass | `domain/tuning/mix.ts` (band + EPS) |
| › New cut points by the position rule | ADDED | Pass | `domain/tuning/position.ts`; `packages/decider/src/rules/cutpoints.ts:37,44` |
| › Anchor and drift stop | ADDED | Pass | `domain/tuning/candidate.ts:160` |
| › Raising applies at once | ADDED | Pass | `domain/tuning/cut-set-step.ts` |
| › Lowering waits for a later look | ADDED | Pass | `domain/tuning/cut-set-step.ts:80`; `domain/tuning/state.ts:5` |
| › Quality guard on lowering | ADDED | Pass | `domain/tuning/guard.ts:28-54` |
| › Revert of a lowering | ADDED | Pass | `domain/tuning/revert.ts`, `domain/tuning/revert-check.ts` |
| › One change per step and cooldown | ADDED | Pass | `domain/tuning/step.ts:12-50`; `domain/tuning/eligibility.ts:11-22` |
| › Lowering margin tuned on flip-flops | ADDED | Pass | `domain/tuning/margin.ts:29,34,40`; `domain/tuning/margin-action.ts:18,48` |
| › Tuning history | ADDED | Pass | `server/ports.ts:73`; `store/sqlite-store.ts:299-311` |
| › Display line and event | ADDED | Pass | `domain/tuning/line.ts:3,24`; `server/tuning-entries.ts:59` |
| › Undo | ADDED | Pass | `server/tuning-edits.ts:53,63,88` |
| › Owner edits | ADDED | Pass | `server/tuning-edits.ts:93` |
| › Tuning overview | ADDED | Pass | `server/tuning-overview.ts:26,108,113,141` |
| › Shown quality metrics | ADDED | Pass | `server/tuning-overview.ts`; `apps/web/src/lib/server/composition/quality-signals.ts:14-31` |
| › Tuning trigger | ADDED | Pass | `server/tuning.ts:31` (span `deciders.tune`), `:47-48` (session or effort only), `:45` (`idle`) |
| › Quality signals port | ADDED | Pass | `server/quality-signals.ts:8`; `fakes/quality-signals.ts:8-25` |
| decider-system-one › Recorded decisions and events | MODIFIED | Pass | `domain/records.ts:40-44`; `server/session-record.ts:13,32`; `server/effort-record.ts:19-20`; `store/sqlite-store.ts:208-248` |
| usage-metrics › Unit rounds | MODIFIED | Pass | `packages/usage/src/domain/metrics/unit-rounds.ts:30-31,169` |
| domain-contracts › App event catalog | MODIFIED | Pass | `packages/contracts/src/events/app-catalog.ts:20,44` |
| composition-root › Decider tuning wiring | ADDED | Pass | `apps/web/src/lib/server/composition/wire-deciders.ts:62-95`; `compose.ts:199` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run test` (cwd: worktree, run fresh in this verify)
**Result**: exit 0. 5245 pass, 0 fail, 573 files [275.45s]

Also fresh in this run:
- `bun run typecheck`, `bun run lint` and `bun run format:check` all exit 0.
- The verifier ran `bun test packages/decider-system-one` (exit 0, 498 pass / 0 fail).
- The verifier ran `bun test packages/usage packages/contracts packages/decider tests/repo tests/web/composition` (exit 0, 1534 pass / 0 fail).

Each scenario of the five delta specs maps to a test, per the plan.md "Scenario → test" table. The verifier checked that every mapped test exists and spot-read these bodies:
- `position.test.ts:11`
- `tuning-overview.test.ts:28,73`
- `sqlite-store.test.ts:219`
- `guard.test.ts:101`
- `tuning-step.test.ts:20`

The test bodies for `margin-action`, `revert`, `step` and `tuning-edits` were matched by title only (see WARNING 2).

| Scenario group | Tests |
|---|---|
| decider-tuning: windows, samples (Tier window, Effort window, Minimum window) | `domain/tuning/samples.test.ts`, `domain/tuning/candidate.test.ts`, `domain/tuning/step.test.ts` |
| decider-tuning: targets, policy | `domain/tuning/targets.test.ts`, `domain/tuning/policy.test.ts`, `testing/store-contract.ts` (both stores) |
| decider-tuning: mix, position, anchor | `domain/tuning/mix.test.ts`, `domain/tuning/position.test.ts`, `domain/tuning/candidate.test.ts` |
| decider-tuning: raise, lowering, guard, revert, one change, cooldown | `domain/tuning/cut-set-step`/`candidate`/`guard`/`revert`/`eligibility`/`step` tests |
| decider-tuning: margin | `domain/tuning/margin.test.ts`, `domain/tuning/margin-action.test.ts`, `domain/tuning/step.test.ts` |
| decider-tuning: history, line, undo, owner edits | `store/sqlite-store.test.ts:219`, `domain/tuning/line.test.ts`, `server/tuning-edits.test.ts`, `server/tuning-step.test.ts` |
| decider-tuning: overview, shown metrics, trigger, port | `server/tuning-overview.test.ts`, `server/tuning-subscriber.test.ts`, `domain/tuning/guard.test.ts:101` |
| decider-tuning: Tuning logic is pure | `tests/repo/decider-system-one-guard.test.ts:91` |
| decider-system-one (7) | `server/decisions.test.ts:208`, `store/migrations.test.ts:61`, `testing/store-contract.ts:459`, existing decision-events and session-decision tests |
| usage-metrics (4) | `packages/usage/src/domain/metrics/unit-rounds.test.ts:24-156` |
| domain-contracts (5) | `packages/contracts/src/events/app-catalog.test.ts:47-87` |
| composition-root (3) | `tests/web/composition/wire.test.ts:1393,1403,1412`; `tests/web/composition/compose.test.ts:890` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code. §1–§11 all match; §1 and §9 omit two recorded deviations (warning below).
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code.

**Per Contracts entry**:

| Entry | Result | Files compared |
|---|---|---|
| `decider.tuned` payload; `TuningParameter`, `TuningCause` | matched | `packages/contracts/src/events/app-catalog.ts:5,7,20-25,44` |
| `quantileAt`, `frontierCut` exported | matched | `packages/decider/src/rules/cutpoints.ts:37,44`; `packages/decider/src/index.ts` |
| `UnitMetrics` byBuilderEffort / byBuilderTier | matched | `packages/usage/src/domain/metrics/unit-rounds.ts:10,30-31` |
| `DecisionRecord` mode, role, milestoneKind | matched | `domain/records.ts:40,42,44` |
| Migrations `202612230000_…columns`, `202612230001_…tables` | matched | `store/migrations.ts:7-66` |
| `DeciderStore.listTuningDecisions` (two queries, subquery) | matched | `store/sqlite-store.ts:208-248` |
| `DeciderStore` tuning methods, `TuningWrite` | matched | `server/ports.ts:21-26,61-83`; `store/sqlite-store.ts:250-345` |
| Domain types (TargetMix/Draft, TuningPolicy, TunedValue, TuningState, TuningHistoryEntry, TuningMetrics, GuardSnapshot, QualityReport/Group, StepInput) | matched | `domain/tuning/types.ts:18-150,201-211` |
| `StepPlan`, `StateAction`, `ChangeAction` | matched, with deviation | `types.ts:152-176` (`StateAction.at?` at `:159`) |
| `QualitySignals`, `InMemoryQualitySignals` | matched | `server/quality-signals.ts:8`; `fakes/quality-signals.ts:8-25` |
| `TuningService`, `TuningServiceDeps` | matched | `server/tuning.ts:13-26`; `server/tuning-types.ts:5-13` |
| `TuningOverview` / `ModeOverview` | matched, with deviation | `server/tuning-overview.ts:26,30,56,108` (`blocked?`, accepted by the user) |
| `TuningServiceToken`, `TuningLifecycleToken` | matched, with deviation | `apps/web/src/lib/server/composition/tokens.ts:137,139` (`{ detach(); idle() }`) |

**apply.md Contract deviations**: all five are confirmed in the code:
- `StateAction.at`;
- the domain unit split (`revert-check.ts`, `cut-set-step.ts`, `state.ts`);
- `tuning-queue.ts:31` `run`;
- `TuningLifecycleToken.idle`;
- `ModeOverview.states[].blocked?`.

**Drift warnings** (non-blocking):

- design.md §1 and §9 do not mention the tuning queue's `run(fn)`. It serialises undo, owner edits and `setTargets` with the steps. They also do not mention `TuningLifecycleToken.idle()`. Both are recorded in apply.md and plan.md only.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` is empty before this receipt)

**Commit range**: `29024439..d9bc822c` (the apply range, then this receipt commit)

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting the warnings below. There are no CRITICAL issues, and the fresh tests are green.
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

### Issues

**CRITICAL**: none.

**WARNING**
1. design.md §1/§9 does not reflect the queue's `run(fn)` serialisation or `TuningLifecycleToken.idle()`. Recommendation: add one line each to design.md §1 (edits share the tuning queue with steps) and §9 or §11 (the lifecycle token holds `detach` and `idle`), during finalize or before archive.
2. The scenario "Tuning writes through the validated store" is covered only for a refused effort cut set (`server/tuning-step.test.ts:20`). A refused tier cut set goes through the same `commitTuning` path but has no test. Recommendation: add a tier case with equal `basicMax`/`broadMax` to `server/tuning-step.test.ts` in a follow-up.

**SUGGESTION**
1. `QualityGroup.meanCostNanoUsd` (`domain/tuning/types.ts:114`) is derived from the usage `meanCostPerUnit` (`CostSummary | "none"`). Unpriced costs are dropped by design (`apps/web/src/lib/server/composition/quality-signals.ts:14-18`). Recommendation: note this mapping next to `QualityReport` in plan.md Contracts so later reviewers do not read it as drift.
2. The deferred minors and debt listed in apply.md, such as the in-memory vs SQLite divergences, `TuningWrite` without targets, and the `DeciderStore` size, remain. Recommendation: track them in one follow-up issue.

**Next step**:

Run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`.
