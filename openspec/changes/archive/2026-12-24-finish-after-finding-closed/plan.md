# Finish After Finding Closed Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A fix round that has started can always be finished, also when its finding is closed meanwhile.

**Architecture:** The unit status derivation in `@livespec/units` treats an open round as not done, and the finish check accepts a round without a commit when nothing is left to fix. `@livespec/fix-loop` only changes its task text. The app composition is unchanged and proves the whole flow.

**Tech Stack:** TypeScript, Bun (`bun test`), go-task.

## Global Constraints

- Production code has no comments except JSDoc that describes the contract for callers.
- Files under `packages/*/src/domain/` do no I/O and read no clock.
- No new dependency, no schema or migration change, no change to a public signature.
- Tests live under `packages/<name>/tests/` and `tests/web/`, never under `src/`.
- If `node_modules` is missing in the worktree, run `bun install --frozen-lockfile` first.
- Commit messages are English conventional commits. Never bypass the git hooks.

## Review Focus

- An earlier red round left commits on the unit branch, the finding is then closed, and the next round adds no commit: the finish merges those commits (Task 1, steps 5 and 6).
- A review round of the unit is in progress with no finding while the implementer finishes without a commit: the finish is accepted (Task 1, step 5).
- The unit's contract changed since its last merge and the new round has no commit: `no-commits` (Task 1, step 5).
- An open finding routed as `question` from the unit's own review: the task does not say that nothing is left (Task 2, steps 1 and 5).
- The last finish was red and the finding is closed: the task shows the failure and does not say that nothing is left (Task 2, step 3).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `UnitState` (`packages/units/src/domain/evidence.ts`) | modified | gains `readonly review?: ReviewFacts` | no |
| `FinishResults` (same file) | modified | loses `review` | no |
| `hasMergedFinish` (`packages/units/src/domain/status.ts`) | modified | now exported: `(unit: Unit, receipts: readonly Receipt[]) => boolean` | no |
| `UnitFindings` (`packages/fix-loop/src/server/unit-findings.ts`) | new | `{ readonly toFix: readonly LoopFinding[]; readonly keepsOpen: boolean }` | no |
| `unitFindings` (same file) | new | `(deps: FixLoopServiceDeps, build: Pick<Build, "changeId" \| "unitId">) => Promise<UnitFindings>` | no |
| `isBuiltForContract` (`packages/fix-loop/src/domain/finish-result.ts`) | new | `(unit: LoopUnit) => boolean` | no |
| `ImplementerTask` (`packages/fix-loop/src/server/task-text.ts`) | modified | gains `readonly keepsOpen: boolean` | no |

`openFindings` in `unit-findings.ts` keeps its signature.

---

## Task 1: Units status and finish of an open round — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/units/src/domain/status.ts`
- Modify: `packages/units/src/domain/evidence.ts`
- Modify: `packages/units/src/server/evidence-state.ts`
- Modify: `packages/units/src/server/evidence-commands.ts`
- Modify: `docs/design/workbench/10-user-and-web-ui.md`
- Test: `packages/units/tests/domain/status.test.ts`
- Test: `packages/units/tests/domain/evidence.test.ts`
- Test: `packages/units/tests/server/evidence-commands.test.ts`
- Test: `tests/web/composition/fix-loop.test.ts` (one expected status)

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `listUnits` reports `running` for a unit with an open round; `finish` accepts a round without a commit when nothing is left to fix. Task 3 relies on both.

- [ ] **Step 1: Write the failing status tests** in `status.test.ts`, inside `describe("deriveStatus")`:

```ts
test("Finding closed while its fix runs keeps the unit running", () => {
  const start = receiptOf(unit, { seq: 2, kind: "start" });
  const closed = f({ review: { latestClean: true, openFindings: 0 } });
  expect(deriveStatus(unit, [green(1), start], closed).status).toBe("running");
  expect(deriveStatus(unit, [green(1), start, green(3)], closed).status).toBe("done");
});
test("a start for another contract does not keep the unit from done", () => {
  const start = receiptOf(unit, { seq: 2, kind: "start", digest: "other" });
  expect(deriveStatus(unit, [green(1), start], f()).status).toBe("done");
});
test("Green last round is done, not stuck", () => {
  expect(deriveStatus(unit, [...[1, 2, 3, 4].map(red), green(5)], f()).status).toBe("done");
});
```

- [ ] **Step 2: Run** `bun test packages/units/tests/domain/status.test.ts`. Expected: only the first new test fails, with `done` instead of `running`.

- [ ] **Step 3: Implement D1** in `status.ts`: `done` also requires `!isRunning(unit, receipts)`. Export `hasMergedFinish` with a JSDoc line. Update the JSDoc of `deriveStatus` to say that a unit with an open round is never `done`. Run the file again. Expected: PASS.

- [ ] **Step 4: Move the review facts (D2).** Add `review?: ReviewFacts` to `UnitState`, remove it from `FinishResults`, set it in `unitStateOf` from `facts.reviews.get(unit.id)`, and remove the merging of `review` from `finishCommand.record`. Run `bun test packages/units`. Expected: the only failure is "Finding closed during its fix" in `evidence-commands.test.ts`, which still expects `done`.

- [ ] **Step 5: Write the failing finish tests.** In `evidence.test.ts`, a new `describe("checkFinish when nothing is left to fix")`. Its facts are built with `finishFacts` from receipts `[start seq 1 at "s0", merged(form, 2, { sha: "h1" }), start seq 3 at "h1"]`, head `"h1"`, `commits: []`, plus the patch of each row:

| Test name | Patch | Expected |
|---|---|---|
| `no finding is open` | `review: { latestClean: true, openFindings: 0 }` | ok, `commits: []` |
| `no review ran` | none | ok, `commits: []` |
| `a review in progress without findings` | `review: { latestClean: false, openFindings: 0 }` | ok, `commits: []` |
| `a finding is open` | `review: { latestClean: false, openFindings: 1 }` | `no-commits` |
| `the merge was for another contract` | the finish receipt has `digest: "old"` | `no-commits` |
| `a red round followed the merge` | receipts continue with a red finish seq 4 at `"h2"` and a start seq 5 at `"h2"`; head `"h2"` | ok, `commits: []` |

Also in `describe("decideFinish")`:

```ts
test("Green last round raises no Stuck request", () => {
  const four = [1, 2, 3, 4].map((n) =>
    receiptOf(form, { seq: n, kind: "finish", outcome: "red", round: n }),
  );
  const r = finish({}, state({ receipts: [...four, receiptOf(form, { seq: 5 })] }));
  if (!r.ok) throw new Error("refused");
  expect(r.value.receipts[0]).toMatchObject({ round: 5, outcome: "green" });
  expect(r.value.stuck).toBeUndefined();
});
```

- [ ] **Step 6: Write the service tests** in `evidence-commands.test.ts`. First add helpers that the tests below share:

```ts
/** Merges the unit at h1, reopens it with one finding and starts its fix round at h1. */
async function fixStarted(id: UnitId, unit = "form"): Promise<void> {
  await startAt(id, "s0", unit);
  commitAt("h1", [own("h1", `add-login/${unit}`)], unit);
  h.verify.script({ kind: "unit", unit }, green);
  must(await h.service.finish(id, {}));
  h.reviews.set(CHANGE, new Map([[id, { latestClean: false, openFindings: 1 }]]));
  await startAt(id, "h1", unit);
  commitAt("h1", [], unit);
}
const closeFinding = (id: UnitId) =>
  h.reviews.set(CHANGE, new Map([[id, { latestClean: true, openFindings: 0 }]]));
/** Plans and locks `api` and a `form` that depends on it. */
async function planDependent(): Promise<UnitId[]> {
  const units = [
    rawUnit("api", { verify: "bun test api.test.ts" }),
    rawUnit("form", { verify: "bun test form.test.ts", depends: ["api"] }),
  ];
  const view = must(await h.service.writePlan(CHANGE, units, { actor: "agent" }));
  h.setPhase("build");
  await h.service.lock(CHANGE);
  return view.units.map((u) => u.id);
}
```

Tests, each named after its scenario:
- `Finding closed during its fix` (existing): the steps up to the second start become `fixStarted(form)`. The rest stays: `commitAt("h2")`, `closeFinding(form)`, clear `h.workspace.calls`, `startAt(api, "s1", "api")`. The expected status of `form` is `running` instead of `done`; `remove form` is still not called.
- `Commit finished after its finding was closed`: `fixStarted`, `commitAt("h2")`, `closeFinding`, `Verify` green. `finish` gives `{ round: 2, outcome: "green", commits: ["h2"] }`, `merge form` was called twice in total, and the status is `done`.
- `Round without a commit after its finding was closed`: `fixStarted`, `closeFinding`, `h.workspace.setAncestor("h1", true)`, `Verify` green. `finish` gives `{ round: 2, outcome: "green", commits: [], merge: { sha: "h1", skipped: true } }`, and the status is `done`.
- `Red round without a commit`: the same with `Verify` red. The receipt is `{ round: 2, outcome: "red" }` and the status is not `done`.
- `Commit of an earlier red round`: `fixStarted`, `commitAt("h2")`, finish red (round 2), `closeFinding` only after `startAt(form, "h2")`, then `commitAt("h2", [])`, `Verify` green. `finish` gives `{ round: 3, outcome: "green", commits: [], merge: { sha: "merge-sha" } }`, `merge form` was called twice in total, and the status is `done`.
- `No commit while a finding is open`: `fixStarted` only. `finish` is refused with `no-commits`; `unitRuns()` and `attempts()` have the same length as before the call.
- `Finding closed while its fix runs`: `planDependent`, `fixStarted(api, "api")`, `closeFinding(api)`. `api` is `running`, starting `form` is refused with `unit-blocked`, and the issues of `h.service.exitIssues` for the `build` phase contain `expect.objectContaining({ code: "unit-not-done", subject: api })`.
- `Dependent unit that already started`: `planDependent`; merge `api` as the first half of `fixStarted` does; start `form` at `"f0"`; reopen `api`, start it at `"h1"` and `closeFinding(api)`. `form` is `running`; after `commitAt("f1")` and `Verify` green its `finish` records a green receipt.
- `Contract changed back during a round`: merge `form`; store it through `h.repo().putUnits` with `digest: "other"`; start it red; store the original unit again; clear `h.workspace.calls`; start `api`. The status of `form` is `done` and `h.workspace.calls` does not contain `remove form`.

- [ ] **Step 7: Run** `bun test packages/units`. Expected failures, all with `no-commits`: the four rows of step 5 that expect ok, and the service tests `Round without a commit after its finding was closed`, `Red round without a commit` and `Commit of an earlier red round`. Everything else passes.

- [ ] **Step 8: Implement D3** in `evidence.ts`: a function `nothingLeftToFix(f: UnitState, unit: Unit): boolean`, true when `hasMergedFinish(unit, f.receipts)` and `(f.review?.openFindings ?? 0) === 0`. `checkFinish` refuses with `no-commits` only when neither this nor `onlyChangeRunMissing` holds.

- [ ] **Step 9: Run** `bun test packages/units`, after changing the status that `Finding closed during its fix` in `tests/web/composition/fix-loop.test.ts` expects from `done` to `running`; run that file too. Expected: PASS. To see that `Contract changed back during a round` guards D4, remove the `hasOpenStart` check from `worktree-cleanup.ts` once, watch the test fail, and restore the check.

- [ ] **Step 10: Update the design doc.** In the derived state table of `10-user-and-web-ui.md`, `running` becomes "start receipt recorded, no finish receipt after it, also when its findings are closed meanwhile", and `done` becomes "green finish receipt at a commit on the branch, no open finding and no round in progress".

- [ ] **Step 11: Commit** the files of this task: `fix(units): keep a unit running until its open round finishes (#370)`.

---

## Task 2: Fix loop task without anything left to fix — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/fix-loop/src/domain/finish-result.ts`
- Modify: `packages/fix-loop/src/server/unit-findings.ts`
- Modify: `packages/fix-loop/src/server/deliver-task.ts`
- Modify: `packages/fix-loop/src/server/task-text.ts`
- Create: `packages/fix-loop/tests/server/unit-findings.test.ts`
- Test: `packages/fix-loop/tests/server/task-text.test.ts`
- Test: `packages/fix-loop/tests/server/finish-round.test.ts`
- Test: `tests/repo/fix-loop-entries.test.ts` (calls `implementerTask`; pass `keepsOpen: false`)

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: the task fact `Nothing left to fix`. Task 3 looks for this label.

- [ ] **Step 1: Write the failing test of `unitFindings`** in `unit-findings.test.ts`. Use `setupLoop` and `h.reviews.add`, and call `unitFindings(h.deps, { changeId: CHANGE, unitId: UNIT })`:

| Test name | Round | Expected |
|---|---|---|
| `an open finding routed to the unit is to fix` | whole change, finding with `unitId: UNIT` | `toFix` has it, `keepsOpen: true` |
| `an open finding of the unit's own review keeps it open` | subject `{ kind: "unit", unitId: UNIT }`, finding without `unitId` | `toFix: []`, `keepsOpen: true` |
| `closed findings and those of other units do not count` | whole change, a closed finding of `UNIT` and an open one of `API` | `toFix: []`, `keepsOpen: false` |

- [ ] **Step 2: Run** `bun test packages/fix-loop/tests/server/unit-findings.test.ts`. Expected: FAIL, `unitFindings` is not exported. Implement it with one `deps.reviews.ofChange` call and let `openFindings` return its `toFix`. Expected: PASS.

- [ ] **Step 3: Write the failing task text tests** in `task-text.test.ts`. The `task` helper gets the default `keepsOpen: false`; the test with an open finding passes `keepsOpen: true`. `green` is `loopReceipt({ seq: 2, round: 1, outcome: "green", run: { outcome: "green", outputTail: "ok" }, merge: { sha: "m" } })`:

| Test name | Input | Contains `Nothing left to fix` |
|---|---|---|
| `Nothing left to fix` | round 2, receipts `[green]` | yes, outside data |
| `Finding that waits for a decision` | the same with `keepsOpen: true` | no |
| `a red finish leaves work` | receipts `[green, red(4, 2)]`, round 3 | no, and `latest-failure` is present |
| `a merge for another contract leaves work` | `green` with `digest: "old"` | no |
| `a first round has work` | `task()` | no |

- [ ] **Step 4: Run** `bun test packages/fix-loop/tests/server/task-text.test.ts`. Expected: only the first new test fails.

- [ ] **Step 5: Write the loop tests** in `finish-round.test.ts`. All start from `setupLoop([unitDone({ status: "reopened" })])` (`scenarios.ts`) with an open finding of `UNIT` in a `loopRound`:
- `Finding closed before the task was delivered`: `h.units.duringStart` closes the finding with `h.reviews.patchFinding(FINDING, { open: false })`; dispatch. The one task input of the session contains `Nothing left to fix`.
- `Finding that waits for a decision`: the finding is in a round with subject `{ kind: "unit", unitId: UNIT }` and has no `unitId`; dispatch. The task input does not contain `Nothing left to fix`.
- `Halted build of a closed finding`: dispatch, end two turns without a report, expect `halted:no-report@2`; close the finding; dispatch again; `h.finishRound()`. `h.units.started` has length 1 and the state is `green@2`.

Run the file. Expected: only `Finding closed before the task was delivered` fails. The other two describe behaviour that already holds and must not be lost.

- [ ] **Step 6: Implement.** `isBuiltForContract(unit)` in `finish-result.ts` is true when `isBuilt(unit)` holds and the latest finish has `unit.digest`. `implementerFacts` adds, when it holds and `keepsOpen` is false, the fact with label `Nothing left to fix` and this value:

```
No finding of this unit is open any more. If no change is needed, report without a new commit.
```

In `deliver-task.ts`, `taskText` reads `unitFindings` once and passes `findings: toFix` and `keepsOpen`. Pass `keepsOpen: false` in `fix-loop-entries.test.ts`.

- [ ] **Step 7: Run** `bun test packages/fix-loop tests/repo/fix-loop-entries.test.ts` and `task lint:types`. Expected: PASS. To see that `Finding that waits for a decision` guards the wiring, pass `keepsOpen: false` in `deliver-task.ts` once, watch it fail, and restore it.

- [ ] **Step 8: Commit** the files of this task: `feat(fix-loop): tell the implementer when no finding is left to fix (#370)`.

---

## Task 3: Whole flow through the app — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Modify: `tests/web/composition/fix-loop.test.ts`

**Interfaces:**
- Consumes: the status and finish rules of Task 1; the behaviour of Task 2.
- Produces: nothing.

- [ ] **Step 1: Extract two helpers** from the existing test `Finding closed during its fix`, in the same file: `reopenForm(w): Promise<FindingId>` (opens a unit review, submits the one `minor` finding, completes the review) and `rejectFinding(w, id): Promise<void>`. What that test checks stays as Task 1 left it.

- [ ] **Step 2: Write the tests.** Each starts with `builtForm(w)`, `reopenForm(w)`, `w.clock.advance(1000)`, `dispatchForm(w)` and `taskOfRound(w, 2)`; `w.verify.outcome` is `green`:
- `Finding closed during the round`: `commitForm`, `rejectFinding`, then submit the report and end the turn, in the order of the spec. The build ends with `{ kind: "ended", outcome: "green", round: 2 }`, the unit is `done`, the last receipt has one commit, and `w.git.isAncestor(clonePath, <that commit>, "livespec/per-ip-cap")` gives `{ ok: true, value: true }`.
- `Finding closed and nothing committed`: `rejectFinding`, `submitReport` with `REPORT`, `w.port.finishTurn(sessionId)`, no commit. The build ends green in round 2, the last receipt has `commits: []`, no Input delivered to the implementer contains `The finish was refused`, and the unit is `done`.
- `Halted build of a closed finding`: commit with `commitForm`, close the implementer session through `SessionPoolToken`, wait for `halted` with reason `session-closed`, `rejectFinding`, advance the clock and dispatch again. `taskOfRound` still finds the closed session at first, so wait with `until` for `(await taskOfRound(w, 2)).sessionId` to differ from the closed one before taking its `taskId`; then submit the report and end its turn. The build ends green in round 2, the receipts are `start, finish, start, finish`, the last one has the commit, that commit is on the change branch, and the unit is `done`.

- [ ] **Step 3: Run** `bun test tests/web/composition/fix-loop.test.ts`. Expected: PASS. These tests prove Tasks 1 and 2 through the real wiring. To see that they can fail, revert the `done` condition of Task 1 once, watch all three fail, and restore it.

- [ ] **Step 4: Run** `task check`. Expected: every step passes.

- [ ] **Step 5: Commit**: `test(composition): finish a fix round whose finding was closed (#370)`.

---

## Scenario → test

New scenarios:

- Round without a commit after its finding was closed → `evidence-commands.test.ts`, same name; `evidence.test.ts`, `no finding is open`
- Red round without a commit → `evidence-commands.test.ts`, same name
- No commit while a finding is open → `evidence-commands.test.ts`, same name; `evidence.test.ts`, `a finding is open`
- Finding closed while its fix runs → `evidence-commands.test.ts`, same name; `status.test.ts`
- Commit finished after its finding was closed → `evidence-commands.test.ts`, same name
- Commit of an earlier red round → `evidence-commands.test.ts`, same name; `evidence.test.ts`, `a red round followed the merge`
- Dependent unit that already started → `evidence-commands.test.ts`, same name
- Green last round → `status.test.ts` and `evidence.test.ts`
- Contract changed back during a round → `evidence-commands.test.ts`, same name
- Nothing left to fix → `task-text.test.ts`, same name; `finish-round.test.ts`, `Finding closed before the task was delivered`
- Finding that waits for a decision → `task-text.test.ts` and `finish-round.test.ts`, same name; `unit-findings.test.ts`
- Finding closed during the round → `tests/web/composition/fix-loop.test.ts`, same name
- Finding closed and nothing committed → `tests/web/composition/fix-loop.test.ts`, same name
- Halted build of a closed finding → `finish-round.test.ts` and `tests/web/composition/fix-loop.test.ts`, same name

Scenarios of the modified requirements that existing tests already cover and that have to stay green:

- `evidence-commands.test.ts` and `evidence.test.ts`, by scenario name → Finishing with uncommitted changes is refused; Missing trailer; Merged-in commits are not the unit's; Conflict resolved by a merge only; Evidence repeated after an environment failure
- `status.test.ts` → Done needs a merged green receipt; Reopened unit being fixed is running
- `status.test.ts` and `reads.test.ts` → Open finding of any severity keeps a unit from done
- `reads.test.ts` → Fix of a finding is a round
- `evidence-commands.test.ts` → Finding closed during its fix (expected status changes, step 6 of Task 1); Leftover worktree is still removed
- `task-text.test.ts` → Resumed round; Fresh owner; Merge conflict; Agent text stays data
- `finish-round.test.ts` → Red round continues by itself; Green ends the loop with an open finding; After the last round; Missing trailer costs no round; Dirty change worktree halts; Verify cannot run after the merge; Two units finish together
