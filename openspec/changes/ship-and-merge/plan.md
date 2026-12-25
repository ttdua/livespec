# Ship And Merge Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** An approved Ship gate becomes a merged change, and an abandoned change blocks nothing.

**Architecture:** `@livespec/shipping` stores one `Shipment` per change and drives it through its stages; everything outside its tables is a port. Closing a change goes through `ChangeClosing`, so the change, its delta and its shipment commit together. Work after the close runs as outbox effects.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, Valibot, `bun:test`.

## Global Constraints

- No new third-party dependency. `@livespec/shipping` imports only `@livespec/contracts`, `@livespec/store`, `kysely` and `valibot`.
- Inside a transaction, read and write only through the unit; no forge, git or service call there. The store has one connection, so a mistake shows up as a test timeout.
- Production code has no comment except doc comments, no type assertion and no lint suppression. An exception needs the owner's approval first.
- Tests live under `packages/<name>/tests/` and `tests/web/`. No real sleep, retry or raised timeout: use `ManualClock` and a manual scheduler.
- Logs, spans and stored problems hold ids, numbers, codes and fixed messages only.
- A test that covers a scenario has the scenario's name as its title.
- TDD: see each new test fail for the stated reason first.
- English everywhere; exact versions; `bun` only.

## Review Focus

- The branch head moves because of our own export commit → the approval is not outdated (Task 6, "Export commit does not outdate the approval").
- The summary is empty or has 300 characters on its first line → the title is still valid and at most 120 characters (Task 5).
- A check appears twice, as a check run and as a status, with one of them failed → the required name counts as failed (Task 2).
- A label such as `livespec:` with nothing after it, or in another case, is on an issue → it names no change and does not keep the issue open (Task 7).
- The project's connection is changed or disconnected while a change is landing → a problem with the code, no crash, and recovery after it is connected again (Task 8).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads["shipment.changed"]` | new | `{ readonly changeId: ChangeId; readonly version: number }` | yes |
| `EventPayloads["pull-request.checks-changed"].state` | modified | `"none" \| "pending" \| "success" \| "failure"` | yes |
| `CheckRun` | modified | `+ readonly required?: true` | yes |
| `PullRequest` | modified | `+ readonly mergeSha?: string` (only when `merged`); `+ readonly fromFork?: true` (head branch not in the repository; added during apply, decided by the owner on 2026-12-24, because a fork can use the branch name of a change); `head` and `headSha` of a merged one are those it was merged with (clarified in iteration 4, decided by the owner on 2026-12-24, because Gitea answers the live head) | yes |
| `ForgePort.deleteBranch` | new | `(repo: RepoRef, branch: string) => F<void>`; a missing branch succeeds | yes |
| `GitStatus` | modified | `+ readonly hasSubmodules?: true` (a submodule is initialised in the worktree; added in iteration 4, decided by the owner on 2026-12-25, because removing the worktree deletes unpushed submodule commits) | yes |
| `ForgePort.getPullRequest`, `updatePullRequest` failure | modified | `unavailable` for an unreadable merged head has `details: { head: string; fromFork?: true }` (added in iteration 4, decided by the owner on 2026-12-25, so that an unrelated pull request can be skipped) | yes |
| `GitPort.containsWork` | new | `(dir: string, commit: string, head: string) => G<boolean>`; needs git 2.38, the new minimum of `@livespec/repo-git` (added in iteration 5, decided by the owner on 2026-12-25, because a forge can name a head its merge does not hold) | yes |
| `RepoWorkspace.fetchMain` | new | `(ref: RepoRef, opts: { auth?: GitAuth }) => Async<void, RepoWorkspaceErrorCode>`; checks the origin, fetches, moves nothing (added in iteration 5, decided by the owner on 2026-12-25, because the merge check needs a fetch that also works on a dirty clone) | yes |
| `GitPort.changedPaths` | new | `(dir: string, ref: string) => G<readonly string[]>`; against the first parent, sorted by code point (added after apply, decided by the owner on 2026-12-24, because a commit message can be copied) | yes |
| `InMemoryForge` hooks | new | `setRequiredChecks(repo, base: string, names: string[])`, `mergeOnForge(repo, n): string` (returns the merge sha), `retarget(repo, n, base: string)`, `openForkPull(repo, pr: NewPullRequest): number` (added with `fromFork`); `setBranchHead` also moves the head of open pull requests from that branch | test entry |
| `applyDeltaInUnit` | new | `(deps: DocsInUnitDeps, unit: DocsUnit, p: ProjectId, c: ChangeId) => Async<ApplyResult, "spec-conflict" \| "invalid-docs">` | yes (`@livespec/durable-docs`) |
| `discardDeltaInUnit` | new | `(deps: DocsInUnitDeps, unit: DocsUnit, p: ProjectId, c: ChangeId) => Promise<void>` | yes |
| `DocsInUnitDeps`, `DocsUnit` | new | `Readonly<{ clock: Clock; ids: IdGenerator }>`; `UnitOfWork<OutboxTables & DocsTables, DomainEvent>` | yes |
| `ChangeUnits` | new | `{ transact<T>(work: (unit: ChangeUnit, bound: BoundPorts) => Promise<T>): Promise<TransactResult<T, DomainEvent>> }` | yes (`@livespec/changes`) |
| `BoundPorts` | new | `Readonly<{ stuck: StuckRaiser; closing: ChangeClosing }>` | yes |
| `ChangeClosing` | new | `{ merged(r: { projectId; changeId; sha: string }): Promise<readonly ExitIssue[]>; abandoned(r: { projectId; changeId }): Promise<"done" \| "merge-in-progress">; returned(r: { projectId; changeId }): Promise<"done" \| "merge-in-progress"> }`; a refusal has written nothing | yes |
| `StuckRequests` | modified | `{ answer(…) }` only; `transact` moves to `ChangeUnits` | yes |
| `ChangesServiceDeps` | modified | `+ units: ChangeUnits`; `stuck: StuckRequests` | yes |
| `ChangeErrorCode` | modified | `+ "merge-in-progress"` | yes |
| `ChangesService.mergeIssues` | new | `(id: ChangeId) => Async<readonly ExitIssue[], ChangeErrorCode>` | yes |
| `Shipment` | new | see below; `approvalWaiting` added in iteration 2, decided by the owner on 2026-12-24, because a waiting approval is no problem | yes (`@livespec/shipping`) |
| `ShippingService` | new | see below | yes |
| Ports `ShipChanges`, `ShipGates`, `ShipDocs`, `ShipRepo`, `ShipForge`, `ShipIssueLinks` | new | see below | yes |
| `shipmentMergedInUnit`, `shipmentAbandonedInUnit`, `shipmentReturnedInUnit` | new | see below | yes |
| Effect kinds | new | `shipping.close-issues`, `shipping.clean-up`, `shipping.release`; payload `{ projectId, changeId }`; keys `change:<changeId>:close-issues`, `:clean-up`, `:release` | no |
| Table `shipment` | new | migration `202701050000_shipping_create_shipments`: `change_id text primary key, project_id text not null, request_id text not null, approved_head text, version integer not null, stage text not null, pull text, merge_sha text, problem text, approval_waiting integer`; index `shipment_project (project_id)`, `shipment_stage (stage)`; `pull` and `problem` are JSON text validated on read | no |
| `changeUnitsOf` | new, replaces `stuckRequestsOf`'s transaction | `(deps: { store: Store; clock: Clock; ids: IdGenerator; requests: InUnitDeps }) => ChangeUnits` | no |
| `shipDocsCheckOf` | new | `(docs: Pick<DurableDocs, "conflicts" \| "validate">) => PhaseExitCheck` | no |
| `ShippingToken`, `ShippingWatcherToken` | new | `ShippingService`; `{ start(): void; stop(): Promise<void> }` | no |

```ts
type ShippedPull = Readonly<{
  number: number; url: string; headSha: string; base: string;
  state: "open" | "closed" | "merged"; checks: readonly CheckRun[]; pushedAt: Date;
}>;
type ShipStep = "publish" | "main-clone" | "record";
type ShipProblem = Readonly<{ step: ShipStep; code: string; message: string }>;
type Shipment = Readonly<{
  changeId: ChangeId; projectId: ProjectId; requestId: RequestId;
  approvedHead?: string; version: number; problem?: ShipProblem;
}> & (
  | Readonly<{ stage: "publishing"; pull?: ShippedPull }>
  | Readonly<{ stage: "open"; pull: ShippedPull }>
  | Readonly<{ stage: "merging"; pull: ShippedPull; approvalWaiting?: true }>
  | Readonly<{ stage: "landing" | "merged"; pull: ShippedPull; mergeSha: string }>
  | Readonly<{ stage: "unrecorded"; pull: ShippedPull; mergeSha: string; problem: ShipProblem }>
  | Readonly<{ stage: "abandoned"; pull?: ShippedPull }>
);

type ShipErrorCode =
  | "actor-not-allowed" | "confirmation-required" | "not-published" | "not-in-ship-phase"
  | "phase-incomplete" | "worktree-dirty" | "pull-request-closed" | "base-changed" | "head-moved"
  | "checks-failed" | "checks-pending" | "no-checks" | "other-merge-in-progress" | "change-moved"
  | "merge-refused" | "change-not-found" | "forge-unavailable" | "workspace-failed";

type MergeRequest = Readonly<{
  changeId: ChangeId; actor: "user" | "agent" | "application";
  headSha: string; confirmed: boolean; withoutChecks?: boolean;
}>;
type IssueClosing = Readonly<{ number: number; closes: boolean; keptOpenBy: readonly string[] }>;

type ShippingService = {
  /** Publishes the latest approved Ship gate of the change when it is new. */
  publishApproved(changeId: ChangeId): Promise<void>;
  merge(r: MergeRequest): Async<Shipment, ShipErrorCode>;
  /** One synchronisation: approvals, unfinished stages, then the pull requests that are due. */
  sync(): Promise<void>;
  shipments(projectId: ProjectId): Promise<readonly Shipment[]>;
  issuesOf(changeId: ChangeId): Async<{ issues: readonly IssueClosing[]; complete: boolean }, "change-not-found">;
  signals(projectId: ProjectId): Promise<ReadonlyMap<ChangeId, readonly ShipReason[]>>;
};
type ShipReason = Readonly<{ code: "external-wait" | "system-problem"; detail: string }>;

type ShipChange = Readonly<{
  id: ChangeId; projectId: ProjectId; name: string; summary: string; fromShaping: boolean;
  version: number; stage: "not-started" | "started" | "merged" | "abandoned";
  phase?: Readonly<{ id: string; kind: PhaseKind; iteration: number }>;
}>;
type ShipChanges = {
  get(id: ChangeId): Promise<ShipChange | undefined>;
  ofProject(id: ProjectId): Promise<readonly ShipChange[]>;
  /** Started, open changes of every project in a phase of kind `ship`. */
  inShip(): Promise<readonly ShipChange[]>;
  mergeIssues(id: ChangeId): Async<readonly { code: string; message: string; subject?: string }[], string>;
  recordMerge(id: ChangeId, sha: string): Async<void, string>;
};
type ShipGates = { approved(id: ChangeId, phaseId: string, iteration: number): Promise<RequestId | undefined> };
type ShipDocs = { deltaLines(p: ProjectId, id: ChangeId): Promise<readonly string[]> };
type ShipRepo = {
  /** Head of the change branch in the main clone; `not-found` when the branch is gone. Needs no worktree. */
  head(id: ChangeId): Async<string, string>;
  /** Whether the change worktree has no uncommitted change. */
  clean(id: ChangeId): Async<boolean, string>;
  /** Whether the branch holds a commit after `since` that is not our export commit. */
  hasOtherCommits(id: ChangeId, since: string): Async<boolean, string>;
  /** Whether the merge commit `mergeSha` holds the work of `head`, after a fetch; `not-found` when the clone does not know one of them. */
  holdsWork(id: ChangeId, mergeSha: string, head: string): Async<boolean, string>;
  exportAndPush(id: ChangeId): Async<void, string>;
  /** Fast-forwards the main clone, then tells whether it contains `sha`; a commit the clone does not have is `contains: false`. */
  updateMain(id: ChangeId, sha: string): Async<{ contains: boolean }, string>;
  removeLocal(id: ChangeId, mergedHead: string): Async<"removed" | "kept", string>;
};
/** `not-found` means that the project was removed. */
type ShipForge = { forProject(p: ProjectId): Async<{ forge: ForgePort; repo: RepoRef; base: string }, string> };
type ShipIssueLinks = { linked(p: ProjectId): Promise<ReadonlyMap<ChangeId, readonly number[]>> };

type ShipmentUnit = UnitOfWork<OutboxTables & ShippingTables, DomainEvent>;
type ShipInUnitDeps = Readonly<{ repos: ShipmentRepositoryFactory; clock: Clock; ids: IdGenerator }>;
type Closed = Readonly<{ projectId: ProjectId; changeId: ChangeId }>;
shipmentMergedInUnit(deps: ShipInUnitDeps, unit: ShipmentUnit, r: Closed): Promise<void>;
shipmentAbandonedInUnit(deps: ShipInUnitDeps, unit: ShipmentUnit, r: Closed): Promise<"done" | "merge-in-progress">;
shipmentReturnedInUnit(deps: ShipInUnitDeps, unit: ShipmentUnit, r: Closed): Promise<"done" | "merge-in-progress">;
```

---

## Task 1: Shipment event and check state — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/contracts/tests/events/catalog.test.ts`, `packages/orchestrator/src/server/event-routing.ts`, `packages/orchestrator/tests/server/event-routing.test.ts`, `packages/usage/src/store/facts-projector.ts`, `apps/web/src/lib/features/board/server/board-tokens.ts`, `tests/web/board/board-tokens.test.ts`

**Interfaces:** Produces the `shipment.changed` event and the check state `none`.

- [ ] **Step 1:** In `catalog.test.ts` add the sample `"shipment.changed": { changeId, version: 2 }`, append the type to the ordered list, change both counts to 50, and add a sample with state `none`. In `board-tokens.test.ts` add `shipment.changed` to the expected events. Run `bun test packages/contracts/tests/events tests/web/board` → FAIL.
- [ ] **Step 2:** Add the payload and key as the last entries of the catalog, `none` to the check state, and the type to `EXTRA` in `board-tokens.ts`. Put it in the ignored list of `routeEvent` and of the facts projector, and in `event-routing.test.ts` where ignored types are listed.
- [ ] **Step 3:** Run `bun test packages/contracts packages/orchestrator packages/usage tests/web/board` and `task lint:types` → PASS. Commit `feat(contracts): add shipment.changed and the none check state (#46)`.

---

## Task 2: Forge port: required checks, merge commit, branch deletion — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/forge/src/rest/required-checks.ts`, `packages/forge/src/gitea/context-glob.ts`, `packages/forge/src/github/branches.ts`, `packages/forge/src/gitea/branches.ts`, `packages/forge/tests/rest/required-checks.test.ts`, `packages/forge/tests/gitea/context-glob.test.ts`, `packages/forge/tests/github/forge-branches.test.ts`, `packages/forge/tests/gitea/forge-branches.test.ts`
- Modify: `packages/contracts/src/ports/forge/port.ts`, `packages/contracts/tests/ports/forge/fake.ts`, `packages/contracts/tests/ports/forge/parts/pull-store.ts`, `packages/contracts/tests/ports/forge/fake.test.ts`, `packages/contracts/tests/ports/forge/parts/pull-store.test.ts`, `packages/contracts/tests/testing/forge.ts`
- Modify: `packages/forge/src/github/checks.ts`, `packages/forge/src/github/forge.ts`, `packages/forge/src/github/mapping.ts`, `packages/forge/src/gitea/checks.ts`, `packages/forge/src/gitea/forge.ts`, `packages/forge/src/gitea/mapping.ts`, their tests under `packages/forge/tests/github/` and `packages/forge/tests/gitea/`, `packages/forge/tests/fixtures/github/contract.json`, `packages/forge/tests/fixtures/gitea/contract.json`, `packages/forge/README.md`
- Modify when the typecheck asks for it: `apps/web/src/lib/features/dev-fixture/server/forge-fixture.ts`

**Interfaces:** Produces `CheckRun.required`, `PullRequest.mergeSha`, `ForgePort.deleteBranch`, the `InMemoryForge` hooks, and `markRequired(checks: readonly CheckRun[], required: readonly RequiredName[]): readonly CheckRun[]` with `type RequiredName = Readonly<{ name: string; matches: (check: string) => boolean }>`.

- [ ] **Step 1 (contracts):** Extend `describeForgeContract`: in "squash merge closes the pull request" assert `mergeSha` equals the result's sha; in "pull request lifecycle" assert `mergeSha` is `undefined`; add "deleted branch" (delete twice → both ok; creating a pull request from it fails). In `fake.test.ts` add "Required check that has not reported" and one test per new hook. Run `bun test packages/contracts/tests/ports/forge` → FAIL.
- [ ] **Step 2:** Extend the port with doc comments and implement the fake. `mergeSha` is `squash-<n>`. The fake computes the marks at read time from the names set for the pull request's base. PASS.
- [ ] **Step 3 (marking):** Tests of `markRequired`: a matching check gets `required: true` and its other fields are kept; a name without a match is appended once as `{ name, state: "pending", required: true }`; the same name required twice is appended once; a run and a status with the same name are both marked. Implement; `summarise` then runs over the result.
- [ ] **Step 4 (glob):** Tests of `contextMatcher(pattern: string): (name: string) => boolean`: `ci / *` matches `ci / go (linux/amd64)` and not `docs / build`; `?` matches one character; `{lint,test}` and `[a-c]` work, `[!a]` negates; `\*` is a literal star; `.` and `(` are literal; the unreadable `[a` and `{a` match only the equal name. Implement as a translation to an anchored `RegExp`; escape every literal character, so a pattern can never inject an expression.
- [ ] **Step 5 (GitHub):** In `forge-branches.test.ts` and `forge.test.ts`, on hand-written exchanges, the scenarios of "GitHub required checks" and "GitHub branch deletion", plus "Merged state" and "Test merge commit is ignored". The requests are `GET /repos/{o}/{r}/branches/{base}` and `GET /repos/{o}/{r}/rules/branches/{base}` (paged, `atCap: "fail"`), with the branch name encoded as one path segment. A ruleset entry is `{ type: "required_status_checks", parameters: { required_status_checks: [{ context: string }] } }`; other types are ignored. Read `unauthorized` and `not-found` from the failed result, never from the status, because a rate-limited 403 is already `rate-limited` there. `deleteBranch` encodes each segment of the branch and keeps the slashes: the path ends with `/git/refs/heads/livespec/per-ip-cap`.
- [ ] **Step 6 (Gitea):** The same for "Gitea required checks", "Gitea branch deletion" and "Merged state". The base branch comes from the pull request read that `getChecks` already makes.
- [ ] **Step 7:** Existing check tests need the added exchanges: a branch answer without required checks. Assert that the span names and the log hygiene tests still pass.
- [ ] **Step 8 (record Gitea):** Run `bun packages/forge/scripts/record-gitea.ts` (Docker context `kiri`). Review the cassette for personal data.
- [ ] **Step 9 (record GitHub, needs the owner):** Ask the owner for the sandbox `<owner>/<repo>` (default branch `main`, no CI, no required checks, issues enabled) and the `gh` user, then run the command in `packages/forge/README.md`. Do not create a repository without being told to. Until it is recorded, `packages/forge/tests/github/contract.test.ts` fails and this task is not done; do not edit the cassette by hand.
- [ ] **Step 10:** Add required checks and branch deletion to `packages/forge/README.md`. Run `bun test packages/contracts packages/forge packages/mcp tests/web` and `task lint` → PASS. Commit `feat(forge): mark required checks, read the merge commit and delete branches (#46)`.

---

## Task 3: Close a delta inside a caller's transaction — implements 3

**Covers:** 3.1
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/durable-docs/src/services/in-unit.ts`, `packages/durable-docs/tests/services/in-unit.test.ts`
- Modify: `packages/durable-docs/src/services/change-lifecycle.ts`, `packages/durable-docs/src/store/docs-repository.ts`, `packages/durable-docs/src/index.ts`, `packages/durable-docs/README.md`

**Interfaces:** Produces `applyDeltaInUnit`, `discardDeltaInUnit`, `DocsInUnitDeps`, `DocsUnit`.

- [ ] **Step 1:** Write the four scenarios of "Closing a delta inside a caller's transaction" on the SQLite store with `transact`. In "Applied delta rolls back with the caller" also assert that B can still not write the locked item. In "Refusal writes nothing" commit the unit after the refusal. Run → FAIL, module not found.
- [ ] **Step 2:** Export `createTx` from `docs-repository.ts` as `docsTxOf(trx)`. Split `applyAndRelease` and `discardChange`: `applyInTx(d, tx, p, c)` and `discardInTx(d, tx, p, c)` return the result with the events to publish. The service publishes them after commit; the in-unit operations record them on the unit.
- [ ] **Step 3:** Run `bun test packages/durable-docs` → PASS, existing tests unchanged. Commit `feat(durable-docs): apply and discard a delta inside a caller's transaction (#46)`.

---

## Task 4: Closing a change through one transaction — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `apps/web/src/lib/server/composition/change-units.ts`, `tests/web/composition/change-units.test.ts`
- Modify: `packages/changes/src/server/ports.ts`, `packages/changes/src/server/deps.ts`, `packages/changes/src/server/run-command.ts`, `packages/changes/src/server/phases.ts`, `packages/changes/src/server/commands.ts`, `packages/changes/src/server/changes-service.ts`, `packages/changes/src/domain/change.ts`, `packages/changes/src/domain/phase-moves.ts`, `packages/changes/src/index.ts`
- Modify: `packages/changes/tests/fakes/ports.ts`, `packages/changes/tests/fakes/index.ts`, `packages/changes/tests/fakes/ports.test.ts`, `packages/changes/tests/server/test-support.ts`, `packages/changes/tests/server/in-unit.test.ts`, `packages/changes/tests/server/phases.test.ts`, `packages/changes/tests/server/commands.test.ts`, `packages/changes/tests/server/reads.test.ts`
- Modify: `apps/web/src/lib/server/composition/requests-adapters.ts`, `apps/web/src/lib/server/composition/wire-requests.ts`, `apps/web/src/lib/server/composition/wire.ts`, `tests/web/composition/stuck-requests-adapter.test.ts`, `tests/web/dev-fixture/board-seed.test.ts`

**Interfaces:** Consumes `applyDeltaInUnit`, `discardDeltaInUnit`. Produces `ChangeUnits`, `BoundPorts`, `ChangeClosing`, `mergeIssues`, `changeUnitsOf`.

- [ ] **Step 1 (ports, no behaviour change):** Move `transact` from `StuckRequests` to `ChangeUnits`, with the doc comment that a refusal returned by `work` still commits. `FakeChangeUnits` takes the database, the clock, the stuck fake and a `FakeChangeClosing`; it runs a real transaction and restores both fakes on a throw. `FakeChangeClosing` records its calls and can be told what to answer. `runCommand` puts `stuck` and `closing` in `UnitContext`. Run `bun test packages/changes` → PASS.
- [ ] **Step 2 (closing):** Tests:
  - `phases.test.ts`: "Refused delta keeps the change open" (closing answers one issue → `phase-incomplete` with it, no row, no event, session not closed); "Merge and doc versions commit together" (saving fails after `closing.merged` → rejects, the closing fake is restored); a merge refused by the gate never calls `closing`; "Return during a merge".
  - `commands.test.ts`: "Abandon during a merge"; an abandoned change calls `closing.abandoned` once; a closed change never calls it.
- [ ] **Step 3:** Call `closing.merged` only after `decideMerge` moved the change, and turn its issues into a refusal without steps or events. Call `closing.abandoned` and `closing.returned` only after the decision succeeded; `returned` also before a Stuck request is raised.
- [ ] **Step 4 (`mergeIssues`):** Scenarios of "Merge issues read". Extract the ship phase check and the issues of `decideMerge` into `mergeBlockers(change, flow, facts)`, used by both. It runs in span `changes.mergeIssues`.
- [ ] **Step 5 (adapter):** `change-units.test.ts` on `createTestStore<AppDatabase>` with real changes and docs: "Abandon releases spec locks"; a recorded merge creates the versions and publishes `doc.version-created`; a throw after the apply leaves delta, locks and change as before; a delta that conflicts answers one `spec-conflict` issue per conflict with source `durable-docs` and the item as subject.
- [ ] **Step 6:** Implement `changeUnitsOf` in `change-units.ts`; move the Stuck raiser there from `requests-adapters.ts`, where `stuckRequestsOf` keeps `answer`. `AppAdapters.stuckRequests` becomes `changeUnits?: ChangeUnits` and `stuckRequests?: StuckRequests`.
- [ ] **Step 7:** Run `bun test packages/changes packages/requests tests/web tests/repo` and `task lint` → PASS. Commit `feat(changes): close a change and its delta in one transaction (#46)`.

---

## Task 5: Shipping package: domain and store — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/shipping/package.json`, `packages/shipping/src/index.ts`, `packages/shipping/src/domain/{shipment,transitions,merge-checks,pull-text,schedule}.ts`, `packages/shipping/src/store/{schema,migrations,rows,shipment-repository,index}.ts`, `packages/shipping/src/server/ports.ts`
- Create: `packages/shipping/tests/domain/{transitions,merge-checks,pull-text,schedule}.test.ts`, `packages/shipping/tests/store/repositories.test.ts`, `packages/shipping/tests/fakes/index.ts`, `packages/shipping/tests/testing/{index,repository-contract}.ts`, `tests/repo/shipping-entries.test.ts`, `tests/repo/shipping-guard.test.ts`
- Modify: `package.json`, `bun.lock`

**Interfaces:** Produces `Shipment` and its types; the transitions `beginPublish`, `forgetMerged`, `published`, `readPull`, `beginMerge`, `mergeEnded`, `merged`, `unrecorded`, `failed`, each `(s: Shipment, …) => Shipment` with the version raised by 1; `checksVerdict(pull: ShippedPull, now: Date): "ready" | "checks-failed" | "checks-pending" | "no-checks"`; `pullText(input: { name: string; summary: string; deltaLines: readonly string[]; issues: readonly number[] }): { title: string; body: string; refs: string }`; `nextReadAt(verdict, now: Date): Date`; `ShipmentRepository`, `sqliteShipmentRepositories`, `shippingMigrations`, `ShippingTables`.

- [ ] **Step 1 (scaffold):** Copy `packages/sample`, name it `@livespec/shipping` with the entries `.`, `./fakes`, `./testing` and the four dependencies. Write both repo tests after `reviews-entries.test.ts` and `reviews-guard.test.ts`; the guard also forbids every other `@livespec/*` package but `contracts` and `store`. Add the workspace dependency at the root and run `bun install`.
- [ ] **Step 2 (transitions):** One test per row of the stage table in `design.md` D1, and:
  - `beginPublish` from `unrecorded` with another head has no `pull`, `mergeSha` or `problem`; from `open` it keeps the pull;
  - `forgetMerged` on `publishing` drops the pull request and keeps the request, the approved head and the stage;
  - `beginPublish` without a head (it could not be read) leaves `approvedHead` absent, and no later transition sets it for the same request (`recordHead` was removed in iteration 2);
  - `beginPublish` with the stored request id throws, because the service must not publish an approval twice;
  - a transition from a stage that does not allow it throws with both names;
  - `failed` with the same step, code and message returns the same object, so nothing is written.
- [ ] **Step 3 (checks):** The four scenarios of "Checks that decide the merge", and a required name present twice with one failure → `checks-failed`. `NO_CHECKS_AFTER_MS = 120_000`.
- [ ] **Step 4 (text):** The three scenarios of "Pull request text", and: a 300-character first line → the title has 120 characters and ends with `…`; an empty summary → the title is the change name alone; `prefixes #12` is unchanged, because `fixes` inside a word is no keyword; `Fix the parser` is unchanged. `refs` holds one `Refs #<n>` per line, ascending.
- [ ] **Step 5 (schedule):** 30 s for `checks-pending`, 5 minutes otherwise. `READ_FAST_MS = 30_000`, `READ_SLOW_MS = 300_000`.
- [ ] **Step 6 (store):** Contract suite against the SQLite repository: "Restart keeps the shipment", "Stale write is refused", `byProject` in change id order, `inStages`, and a corrupt `pull` text throws naming the change. The repository is `{ get(id); byProject(p); inStages(stages); insert(s); save(s, expectedVersion): Promise<boolean> }`. Implement the migration, rows with Valibot, and the repository.
- [ ] **Step 7:** Run `bun test packages/shipping tests/repo` and `task lint` → PASS. Commit `feat(shipping): shipment stages, merge checks and storage (#46)`.

---

## Task 6: Shipping service: publish, watch, merge, land — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6
**Difficulty:** Very Hard
**Blocked by:** Task 5

**Files:**
- Create: `packages/shipping/src/server/{deps,change-queue,write,publish,find-pull,read-pull,land,merge,sync,watcher,shipping-service}.ts`
- Create: `packages/shipping/tests/fakes/ports.ts`, `packages/shipping/tests/server/test-support.ts`, `packages/shipping/tests/server/{publish,read-pull,land,merge,sync,watcher,observability}.test.ts`
- Modify: `packages/shipping/src/server/ports.ts`, `packages/shipping/src/index.ts`, `packages/shipping/tests/fakes/index.ts`

**Interfaces:** Consumes Task 5. Produces `createShippingService(deps: ShippingDeps): ShippingService`; `createShippingWatcher(deps: { service: Pick<ShippingService, "sync">; scheduler?: Scheduler; logger: Logger }): { start(): void; stop(): Promise<void> }`. `ShippingDeps` holds `db`, `repos`, the six ports, `queue: ChangeQueue`, `clock`, `ids`, `bus`, `logger`, `tracer`. An absent `scheduler` means a local `setTimeout` default, as in `packages/usage/src/server/retention-sweep.ts`.

- [ ] **Step 1 (foundation):** Fakes of the six ports: the repo fake has a head, a clean flag, commits and arranged failures; the forge fake is `InMemoryForge` behind `ShipForge`, and its branch head follows the repo fake's push; `recordMerge` of the changes fake moves the stored shipment through a callback. `setupShipping()` creates change `per-ip-cap` in `ship` iteration 1 on a real test store. `change-queue.ts` exports `createChangeQueue(): ChangeQueue` with `run<T>(changeId, work): Promise<T>`, first in first out per change, freed on a throw. One queue is created per application and passed in `ShippingDeps`, so the service and the effect handlers share it. Only entry points take it: `publishApproved`, `merge`, each change step of `sync`, and the `release` handler (Task 7). `land`, `publish` and `readPull` are called inside it and never take it, because a nested `run` for the same change would wait for itself. `write.ts` saves with the expected version in one unit, records `shipment.changed` when the stage or problem changed, publishes after commit and answers `"stale"` on a lost race.
- [ ] **Step 2 (publish):** The scenarios of "Publishing on Ship gate approval", "Approval after the pull request was merged", "Only approved work is published", "Publishing survives failures and stops" (without "Stop during an abandoned publish", Task 7) and "Problem reaches the board". The order of one attempt: gate and phase check → read `head` → store `publishing` with it as `approvedHead`, before any forge call → when a pull request is stored, read it → `hasOtherCommits` → a merged pull request with the same head, or with an outdated approval, lands (the second gives `unrecorded` with `head-moved`); merged with another head and a valid approval → `forgetMerged`; not merged and outdated → the problem `approval-outdated` → `exportAndPush` → create, update or find the pull request → store `open`. From `unrecorded` the pull request is known to be merged, so the head comparison comes first and `publishing` is stored only when the heads differ. When `head` cannot be read, an `unrecorded` shipment keeps its pull request and merge commit and stores the request without a head and the problem `approval-outdated` (changed in iteration 2); in every other case `publishing` is stored with the problem and without a head, and every later attempt under that request ends with `approval-outdated` (changed in iteration 2: storing the head found later would approve unseen commits). Add a test: the head of an `unrecorded` change cannot be read once after a new approval → the pull request and merge commit are kept, and the next sync lands them while the branch head is the merged head. A lost final write reloads the shipment: `abandoned` → close the pull request; otherwise (the change returned) → store the result again on the reloaded shipment. Add tests: "Forge down at the second approval" (the forge fails, the agent commits, the next sync → `approval-outdated`, nothing pushed) and "Return while the pull request is created" (the shipment is `open` with the new pull request).
- [ ] **Step 3 (find):** `find-pull.ts` answers the open pull request whose head is the branch: list the open items, read the pull requests with the expected title first, then the others in number order.
- [ ] **Step 4 (read):** The scenarios of "Watching pull requests" and "One query for a project". Compare number, state, head and checks by value. A merged pull request goes to landing after the write.
- [ ] **Step 5 (land):** The scenarios of "Landing a merged pull request" that need no real git, "Merge that cannot be recorded" and "Merge made on the forge"; "Merged while a second publish fails" runs through `sync()`, because the publish retry comes before the read there. The order: phase of kind `ship`, else `not-in-ship-phase` → stored `base` → head equal to the branch head, where a branch that is gone counts as `head-moved` → `updateMain` → `contains` → `recordMerge`. The forge is not read again: number, base, head and merge commit are stored. An `updateMain` failure, or a `head` failure other than `not-found`, keeps `landing` with step `main-clone` and its code; for an `unrecorded` shipment it keeps `unrecorded` and its problem. Add a test: the change worktree was deleted by hand and the branch is left → the change is recorded merged. Fixed messages, for example `the main clone could not be fast-forwarded (not-fast-forward)`.
- [ ] **Step 6 (merge):** The scenarios of "Merge command", "One merge at a time" and "Squash merge", and one test that arranges every failing condition at once and removes them one by one, which asserts the order of the refusals. `worktree-dirty` comes from `clean`, `head-moved` from `head`; a failure of either is `workspace-failed`. The whole command runs in the change queue and calls `land` in it. On `"stale"` before `merging`: read the change again; phase, iteration and stage unchanged → decide again, else `change-moved`; three attempts, then throw. After a failed `squashMerge`, always read the pull request.
- [ ] **Step 7 (sync and watcher):** `sync` runs, one change after another: new approvals of `inShip()`, shipments in `publishing`, `merging`, `landing` and `unrecorded`, then reads that are due. A throw for one change is logged with its id and does not stop the others. The due times are in memory. The watcher runs `sync` at start and 30 s after each run ended, never two at once; `stop` cancels the timer and waits for the running one. Tests with a manual scheduler: "Stopped watcher reads nothing", a slow run is not overlapped, a failing change does not stop the next.
- [ ] **Step 8:** "Refused merge is traced" and "Token stays out of logs". Run `bun test packages/shipping` and `task lint` → PASS. Commit `feat(shipping): publish, watch, merge and land a change (#46)`.

---

## Task 7: Shipping service: after the close, issues and status — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:**
- Create: `packages/shipping/src/domain/issue-links.ts`, `packages/shipping/src/domain/reasons.ts`, `packages/shipping/src/server/{in-unit,issues,effect-handlers,signals}.ts`
- Create: `packages/shipping/tests/domain/{issue-links,reasons}.test.ts`, `packages/shipping/tests/server/{in-unit,issues,effect-handlers,signals}.test.ts`
- Modify: `packages/shipping/src/server/shipping-service.ts`, `packages/shipping/src/index.ts`

**Interfaces:** Consumes Task 6. Produces the three in-unit functions, `shippingEffectHandlers(deps: ShippingDeps): Readonly<Record<ShippingEffectKind, EffectHandler>>`, `issuesOf`, `signals`.

- [ ] **Step 1 (in-unit):** `shipmentMergedInUnit` moves the shipment to `merged` and enqueues `close-issues` and `clean-up`; without a shipment it does nothing, because only a shipped change has a merged branch. `shipmentAbandonedInUnit` answers `merge-in-progress` for `merging` and `landing`, otherwise moves an existing shipment to `abandoned` and always enqueues `release`. `shipmentReturnedInUnit` answers the same refusal, otherwise raises the version of an existing shipment. Each records `shipment.changed` when it wrote. Test each stage, a rollback, and "Return while the forge is read" against the real function.
- [ ] **Step 2 (links):** `closingOf(issue: { number: number; labels: readonly string[] }, changes: readonly ShipChange[], links, merged: ChangeId): IssueClosing` is pure: linked changes are those of `links` and of labels `livespec:<name>` that name a change; it closes when none is `not-started` or `started`, `merged` aside. Tests: the issue scenarios of "Closing issues after a merge" and `livespec:` with an empty name.
- [ ] **Step 3 (`issuesOf` and `close-issues`):** The candidates are the change's linked numbers and, when `fromShaping`, the open issues with its label. The comment is `Merged in #<pr>: <names>.` followed by a blank line and `<!-- livespec:change:<changeId>:close-issues:<n> -->`. Order: comment unless the marker exists, then close. `not-found` is done. Every other failure throws with the operation and code only.
- [ ] **Step 4 (`clean-up`, `release`):** The scenarios of both clean-up requirements and "Stop during an abandoned publish". `clean-up`: `forProject` first, done on `not-found`; then `removeLocal`, a `warn` when `kept`, then `deleteBranch`. `release` runs in the change queue, so it waits for a running publish: read the stored pull request and close it when open; when there is none, or it is not open, also search an open one by the branch as its head and close that; the search is skipped when the change has no shipment; then per open linked issue comment `Change <name> was abandoned.` with a marker and remove the label. An abandoned change without a shipment, links or `fromShaping` returns before `forProject`. `forProject` answering `not-found` is done. Test "Stop during an abandoned publish" twice: without a stored pull request, and with a stored closed one whose replacement was created. Test the service and the handlers built from the same `ShippingDeps`: a `release` started during a publish waits for it and closes its pull request.
- [ ] **Step 5 (reasons):** The scenarios of "Shipping status reasons". Details: `Opening the pull request`, `CI running on PR #7`, `Checks failed on PR #7`, `PR #7 ready to merge`, `PR #7 has no checks`, `Merging PR #7`, `Recording the merge of PR #7`. `signals` reads the shipments and the changes of the project once each. The time comes from the clock, because `no-checks` depends on it.
- [ ] **Step 6:** Run `bun test packages/shipping` and `task lint` → PASS. Commit `feat(shipping): close issues, clean up and report the status (#46)`.

---

## Task 8: Wire shipping into the application — implements 8

**Covers:** 8.1, 8.2, 8.3, 8.4
**Difficulty:** Hard
**Blocked by:** Task 4, Task 7

**Files:**
- Create: `apps/web/src/lib/server/composition/shipping-adapters.ts`, `apps/web/src/lib/server/composition/ship-repo.ts`, `apps/web/src/lib/server/composition/wire-shipping.ts`
- Create: `tests/web/composition/shipping-adapters.test.ts`, `tests/web/composition/shipping.test.ts`, `tests/web/composition/support/shipping-world.ts`
- Modify: `apps/web/package.json`, `bun.lock`, `apps/web/src/lib/server/composition/{tokens,wire,compose,wire-effects,wire-requests,change-units}.ts`
- Modify: `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`, `tests/web/composition/requests.test.ts`, `tests/web/composition/change-units.test.ts`, `tests/web/composition/support/app-setup.ts`, `tests/web/support/app-modules.ts`, `tests/web/support/sessions.ts`, `tests/web/settings/delete-project-data.test.ts`

**Interfaces:** Consumes Tasks 4 and 7. Produces `ShippingToken` for #55 and `bindShipping`, `startShipping`, `shippingEffectContribution`.

- [ ] **Step 1 (adapters):** Tests, then code:
  - `shipChangesOf` reads through `sqliteChangeRepositories`, never through `listChanges`, which would call the shipping signals again; `mergeIssues` and `recordMerge` use the changes service, resolved on first use; `inShip` reads each project's open changes; `fromShaping` is `shapingId !== undefined`.
  - `shipGatesOf`: the approved `ship-gate` requests among `gates(…)`, newest last; `undefined` for none.
  - `shipDocsOf`: one line per operation, `- Added requirement: Per-IP cap`, `- Changed capability: rate-limit`, `- Removed glossary term: Cap`; the name of a removed item comes from the living docs.
  - `shipForgeOf`: the project forge plus the project's integration branch; an unknown project is `not-found`.
  - `ship-repo.ts`: credentials per call from the project's connection and the token source, as `run-clone-job.ts` does; `hasOtherCommits` walks first parents and accepts only the message `docs(specs): export <change>`; `head` is `resolveCommit` of the branch, `clean` the status of the worktree; `updateMain` is `fastForwardMain`, then `isAncestor` in the main clone, whose `not-found` becomes `contains: false`; `removeLocal` keeps everything unless every worktree is clean, the head equals `mergedHead` and each `livespec/<change>--*` head is an ancestor of it.
  - `shipDocsCheckOf`: the scenarios of "Durable docs check of the ship phase".
  - A disconnected connection gives an error result, not a throw.
- [ ] **Step 2 (wiring):** `bindShipping` binds the shared `ShippingDeps` with its one queue, the service and the watcher; the effect contribution uses the same deps. Its deps resolve the changes and shapings services on first use, because the changes service takes the shipping signals and exit check. Add the effect contribution, `shippingMigrations` in `compose.ts`, the signal source after `open-request`, the exit check after the reviews one, and the three in-unit calls in `changeUnitsOf`: refuse first, then the delta, then the shipment. Add `shippingMigrations` to the six test module lists (`tests/web/settings/delete-project-data.test.ts` has its own) and the module to the migration expectations of `compose.test.ts`.
- [ ] **Step 3 (start):** `startShipping(r)`, called after `startRequests`: subscribe to `request.answered` (load the request; a `ship-gate` answered `approve` calls `publishApproved`, not awaited, failures logged), then start the watcher, with `a.scheduler` when it is set and the watcher's own default otherwise. Disposal unsubscribes and stops the watcher. Tests: "Watcher stops on dispose", "Data directory from before the shipping migrations".
- [ ] **Step 4 (world):** Add three options to `setup` in `app-setup.ts`: `git` (default a new `InMemoryGit`), `wrapForge: (forge: InMemoryForge) => ForgePort` (default the forge itself) and `mainSessions` (default `FakeMainSessions`). `shipping-world.ts` uses them with `defaultForge: true`, an `InMemoryGit` remote at the project's clone URL, the project's main clone opened through `RepoWorkspace`, and main sessions that open the change worktree through `RepoWorkspace.openChange` as `main-session-request.ts` does. A second clone acts as the forge: before `createPullRequest` it copies the pushed branch head to `InMemoryForge`, and at `squashMerge` it commits to `main` and pushes. It offers `shipReady({ issues, delta })` and `approveShipGate(changeId)` through the real requests service.
- [ ] **Step 5 (wired tests):** "Approved gate opens a pull request in the wired app", "Merged change in the wired app", "Abandoned change in the wired app", "Next worktree starts from the merged code", "Issue with another open change stays open", and a connection removed while landing, then connected again.
- [ ] **Step 6:** Run `bun test tests/web tests/repo packages` and `task lint` → PASS. Commit `feat(web): ship changes from the approved gate to the merge (#46)`.

---

## Task 9: Acceptance on real git, and docs — implements 9

**Covers:** 9.1, 9.2, 9.3
**Difficulty:** Normal
**Blocked by:** Task 8

**Files:**
- Create: `tests/web/composition/ship-repo.e2e.test.ts`
- Modify: `docs/design/workbench/01-workflow.md`, `docs/design/workbench/30-platform.md`

- [ ] **Step 1:** On `startGitServer` and `GitCli`, with `RepoWorkspace` built with the scheme of the test server: `exportAndPush` publishes the branch with the export commit; after a squash commit on the server's `main`, `updateMain` answers `contains: true` and a change opened afterwards contains that commit; a diverged main clone is `not-fast-forward`; a merge commit that was removed from the server's `main` before the clone fetched it answers `contains: false`; `removeLocal` removes a clean change with a merged unit, and keeps a dirty one, one with a later commit, and one with an unmerged unit branch; no recorded log or error contains the token.
- [ ] **Step 2:** `01-workflow.md`: under "Ship, PR and merge", required checks and the rule without them, one merge at a time, the merge that cannot be recorded, merges made on the forge; in the forge table, the deleted remote branch. `30-platform.md`: `ship-and-merge` rows in the §7 table (publish and landing R5, closing a change R3, work after the close R4), and `ChangeUnits` in the R3 row.
- [ ] **Step 3:** Run `task check`, `task test:os` and `task e2e:journeys:replay`. The dev fixture abandons and merges changes: if a journey about failed effects changes, the release effect must not fail there; fix the cause, do not record the cache again. Commit `docs(workbench): describe shipping and test it on real git (#46)`.

---

## Task 10: Fix iteration 2 — implements 10

Blocked by: 9

Source: `verify.md` of iteration 1 (C1, W1 to W7). No public contract changes except `Shipment.approvalWaiting` (step 4d); `recordHead` and the signatures of `textOf` and `putPull` are internal to `@livespec/shipping`. Every step starts with a failing test.

- [ ] **Step 1 (C1):** "Branch head unreadable at the approval". Remove `recordHead` and the fallback `s.approvedHead ?? head`; an absent approved head counts as outdated in `publishHead`. Replace the test "a head that cannot be read is stored by the next attempt".
- [ ] **Step 2 (W1):** "Issue known by its label". `textOf` takes its issues from `issueNumbersOf`, for the body and the squash message; a failed forge read fails the publish with a problem, and refuses the merge as other failed forge reads do. A change with neither links nor a Shaping makes no issue call.
- [ ] **Step 3 (W2):** "Closing keyword in HTML", without a length limit and in linear time: a 200,000 character text of repeated keywords and unclosed `<` or `<!--` must not take quadratic time.
- [ ] **Step 4 (W3):** "Pull request merged before it was stored". Every attempt that finds a stored `publishing` shipment without a pull request, or with a closed one, searches, whatever its request: `searchItems` with the change name, then the merged pull requests into the integration branch, whose head branch is the change branch, whose `headSha` is the branch head, and that are not from a fork. The search comes after the approval is found to cover the head and before the push, so that a branch the forge deleted is not pushed again. The found one goes through the existing path of a pull request that ended.
- [ ] **Step 4b (review of iteration 2):** "Branch head unreadable after a merge" and "Commit after an approval during the landing". A new approval met in `merging`, `landing` or `unrecorded` is stored by one transition with the head when it can be read; the only table change is the column of step 4d. "Approval during the landing is not lost": an `unrecorded` shipment publishes its stored approval when `approvedHead` is known, `hasOtherCommits(merged head)` is true and `hasOtherCommits(approvedHead)` is false.
- [ ] **Step 4c (second review):** "Commit while the approval waits for a running merge": request and head are read before the queue, by the service and by the synchronisation. Coverage is checked again directly before the push. The decisions about an approval move from `publish.ts` to `approval.ts`.
- [ ] **Step 4d (owner's decision):** "Approval waiting for a merge". `approvalWaiting` on `merging` and the column `approval_waiting` in the unreleased migration `202701050000_shipping_create_shipments` replace the problem code `merge-in-progress`.
- [ ] **Step 5 (W4):** "Shipping problem appears live" as a technical check (e2e Army) that reaches the row through `shipment.changed`.
- [ ] **Step 6 (W5, W6):** Assert the whole THEN of "Main clone cannot be fast-forwarded", "Stop between the merge and the record", "Problem reaches the board" and "Code under the export message"; add "Failed row leaves no Stuck request".

---

## Task 11: Fix iteration 3 — implements 11

Blocked by: 10

Source: `verify.md` of iteration 2 (W1, W2). No public contract or schema change.

- [ ] **Step 1 (W1):** "Damaged index needs force" on real git, and "Local removal fails". `GitCli.removeWorktree` and the worktree lifecycle answer `dirty` for every failed status of an existing folder; the clean-up effect deletes the remote branch before it reports a failed local removal. The test "an unreadable worktree status refuses the cleanup and removes nothing" follows.
- [ ] **Step 2 (W2):** "Pull request deleted on the forge" and "Repository no longer visible". `fetchPullState` turns `not-found` into the stored pull request with state `closed` when `listOpenItems` succeeds, because a forge also answers 404 when the token lost its access; a merge that may have happened must not be released then.
- [ ] **Step 3 (review):** "Access lost during the abandon": `closePulls` fails when the open items cannot be listed. A pull request stored as merged is never turned into a closed one; one stored as closed is not listed again and is read every 5 minutes. A status that timed out fails `removeLocal` instead of answering `kept`. A worktree with an unreadable status is logged as `warn` with its code, and kept work is logged also when the remote deletion failed.
- [ ] **Step 4 (second and third review):** "Merged pull request deleted on the forge"; `issuesOf`, the issue steps and the closing of pull requests share one rule for "gone"; a single `not-found` of the issue list does not drop the labelled issues.

---

## Task 12: Fix iteration 4 — implements 12

Blocked by: 11

Source: `verify.md` of iteration 3 (C1, W1, W2) and the rebase onto the timeline dialogs. The meaning of `PullRequest.head` and `headSha` is stated; steps 5 and 6 add two optional fields, see Contracts.

- [ ] **Step 1 (C1, W1):** Doc comments of `PullRequest`; the contract scenario "Branch moved after the merge" in `describeForgeContract`, with an optional setup hook that pushes a commit to the branch, so that a forge without a recording of it is skipped by name. The Gitea adapter reads the merged head from the ref and the branch from `head.label` in every operation that answers a pull request. Record the Gitea exchange with the documented script.
- [ ] **Step 2 (C1 in the service):** the scenario "Second pull request fails once" and a merge between the read and the push, through the Gitea adapter or an equivalent of its answers, record nothing merged that is not in the merged head.
- [ ] **Step 3 (W2):** "Unsaved work in an ignored submodule" on real git. The flag `--ignore-submodules=none` added to the status is taken out again by step 5.
- [ ] **Step 4 (rebase):** an open change dialog follows `shipment.changed` and `pull-request.checks-changed`, because it shows the status reasons of the change ("Timelines update live" in `ui-timelines`). The dialogs of dependent changes and of sessions show it too.
- [ ] **Step 5 (review, owner's decision):** `GitStatus.hasSubmodules`; "Unpushed commit in a submodule", "Submodule that is not initialised". Every target is checked before the first removal; clean worktrees are removed without `--force`.
- [ ] **Step 6 (review, owner's decision):** "Unreadable pull request of another branch", with the branch in the error details. The abandon clean-up does not read a pull request that is stored as merged.
- [ ] **Step 7 (owner's consent):** "Branch moved after the merge" recorded for GitHub on `ttdua/livespec-forge-sandbox`.
- [ ] **Step 8 (second review):** the abandon clean-up counts a pull request with an unreadable merged head as merged; a locked worktree is refused with `dirty`; a test holds that an unforced removal calls git without `--force`; "Worktree with a submodule is kept".

---

## Task 13: Fix iteration 5 — implements 13

Blocked by: 12

Source: `verify.md` of iteration 4 (V1, and the test gaps of S11). New public: `GitPort.containsWork`, `RepoWorkspace.fetchMain`, `ShipRepo.holdsWork`; git 2.38.

- [ ] **Step 1:** `GitPort.containsWork` in the port, the fake, `describeGitContract` ("Work of a merged head") and the CLI adapter; minimum git 2.38 in `packages/repo-git`, its README and the environment check ("Git below the minimum").
- [ ] **Step 2:** `ShipRepo.holdsWork` and one place that corrects the head of a merged pull request, used by every read of a stored one, by the answer of an update and by the search for a lost one. "Merged on the forge during a push" in the service and through the Gitea adapter with real git.
- [ ] **Step 2b (review):** "Merge that git cannot repeat"; the rebased commits are paired by author, author time and subject too; a git failure in the check is never taken for an unknown head; the message for a merge commit that is not found names the way out.
- [ ] **Step 3:** The missing assertions of S11: the answer of the return in "Living docs changed by another merge" and "Pull request closed after a lost answer", an open request in "Unapproved gate publishes nothing".

---

## Scenario → test

Every test has the scenario's name as its title. `S` is `packages/shipping/tests`, `W` is `tests/web/composition`. Scenarios of a MODIFIED requirement that did not change keep their existing test in the file named.

**ship-and-merge**

- Entries resolve → `tests/repo/shipping-entries.test.ts`
- Domain stays pure → `tests/repo/shipping-guard.test.ts`
- Restart keeps the shipment → `S/store/repositories.test.ts`
- One query for a project → `S/server/read-pull.test.ts`
- Stale write is refused → `S/store/repositories.test.ts`
- Project without CI → `S/server/sync.test.ts`
- Problem reaches the board → `S/server/land.test.ts`
- Approval opens the pull request → `S/server/publish.test.ts`
- Second approval updates the same pull request → `S/server/publish.test.ts`
- New gate in the same iteration publishes again → `S/server/publish.test.ts`
- Unapproved gate publishes nothing → `S/server/publish.test.ts`
- Pull request closed on the forge is replaced → `S/server/publish.test.ts`
- Remaining commits get their own pull request → `S/server/publish.test.ts`
- Second pull request fails once → `S/server/publish.test.ts`
- Approval after the docs were repaired → `S/server/publish.test.ts`
- Commit after a failed publish → `S/server/publish.test.ts`
- Branch head unreadable at the approval → `S/server/publish.test.ts`
- Commit while the approval waits for a running merge → `S/server/publish.test.ts`
- Branch head unreadable after a merge → `S/server/publish.test.ts`
- Commit after an approval during the landing → `S/server/publish.test.ts`
- Approval during the landing is not lost → `S/server/publish.test.ts`
- Merged pull request deleted on the forge → `S/server/publish.test.ts`
- Export commit does not outdate the approval → `S/server/publish.test.ts`
- Code under the export message → `W/shipping-adapters.test.ts, W/shipping.test.ts, and on real git W/ship-repo.e2e.test.ts`
- Return during a failing publish → `S/server/publish.test.ts`
- Approval missed before a stop → `S/server/sync.test.ts`
- Dirty worktree blocks the publish → `S/server/publish.test.ts`
- Pull request created before a stop is found again → `S/server/publish.test.ts`
- Unreadable pull request of another branch → `S/server/publish.test.ts`
- Pull request merged before it was stored → `S/server/publish.test.ts`
- Fork with the same branch name → `S/server/effect-handlers.test.ts and S/server/publish.test.ts`
- Abandoned during the publish → `S/server/publish.test.ts`
- Stop during an abandoned publish → `S/server/effect-handlers.test.ts`
- Standard description → `S/domain/pull-text.test.ts`
- Closing keyword is defused → `S/domain/pull-text.test.ts`
- Closing keyword in markup → `S/domain/pull-text.test.ts`
- Issue known by its label → `packages/shipping/tests/server/publish.test.ts`, `merge.test.ts`
- Closing keyword in HTML → `S/domain/pull-text.test.ts`
- Change without a delta or issues → `S/domain/pull-text.test.ts`
- Check result is stored and published once → `S/server/read-pull.test.ts`
- Polling slows down when checks are settled → `S/server/sync.test.ts`
- Failed read keeps the state → `S/server/read-pull.test.ts`
- Merge that git cannot repeat → `S/server/merged-head.test.ts`
- Merge commit not in the clone yet → `S/server/sync.test.ts`
- Merged on the forge during a push → `S/server/merged-head.test.ts`, `W/shipping-gitea.test.ts`, `W/shipping-real-git.e2e.test.ts`
- Pull request deleted on the forge → `packages/shipping/tests/server/sync.test.ts`
- Repository no longer visible → `packages/shipping/tests/server/sync.test.ts`
- Stopped watcher reads nothing → `S/server/watcher.test.ts`
- Optional failure does not block → `S/domain/merge-checks.test.ts`
- Required check pending or failed → `S/domain/merge-checks.test.ts`
- No required check → `S/domain/merge-checks.test.ts`
- No checks right after the push → `S/domain/merge-checks.test.ts`
- Merge refused while a required check is pending or failing → `S/server/merge.test.ts`
- Stored state is not trusted → `S/server/merge.test.ts`
- Only the user merges → `S/server/merge.test.ts`
- Merge needs confirmation → `S/server/merge.test.ts`
- No CI needs an acknowledgement → `S/server/merge.test.ts`
- Commit after the approval → `S/server/merge.test.ts`
- Commit pushed outside the application → `S/server/merge.test.ts`
- Pull request retargeted on the forge → `S/server/merge.test.ts`
- Unmet exit condition → `S/server/merge.test.ts`
- Another change is landing → `S/server/merge.test.ts`
- Return while the forge is read → `S/server/merge.test.ts`
- Merge is a squash → `S/server/merge.test.ts`
- Answer lost after the forge merged → `S/server/merge.test.ts`
- Stop during the merge → `S/server/sync.test.ts`
- Synchronisation during a slow merge → `S/server/sync.test.ts`
- Pull request closed after a lost answer → `S/server/merge.test.ts`
- Forge refuses the merge → `S/server/merge.test.ts`
- Repeated merge command → `S/server/merge.test.ts`
- Next worktree starts from the merged code → `W/shipping.test.ts, and on real git W/ship-repo.e2e.test.ts`
- Main clone cannot be fast-forwarded → `S/server/land.test.ts`, `W/shipping.test.ts`
- Abandon while the forge merges → `S/server/in-unit.test.ts`
- Stop between the merge and the record → `S/server/land.test.ts`, `W/shipping.test.ts`
- Living docs changed by another merge → `S/server/land.test.ts`
- Abandon after a refused record → `S/server/land.test.ts`
- New commits are not recorded as merged → `S/server/land.test.ts`
- Dirty main clone after a refusal → `S/server/land.test.ts`
- Merge commit removed from the integration branch → `S/server/land.test.ts`
- Merged on the forge → `S/server/land.test.ts`
- Unpushed commits → `S/server/land.test.ts`
- Merged while a second publish fails → `S/server/land.test.ts`
- Merged while the change is in build → `S/server/land.test.ts`
- Last change closes the issue → `S/server/effect-handlers.test.ts`
- Issue with another open change stays open → `S/server/effect-handlers.test.ts and W/shipping.test.ts`
- Issue created by a Shaping → `S/server/effect-handlers.test.ts`
- Repeat after the comment → `S/server/effect-handlers.test.ts`
- Label of an unknown change → `S/server/effect-handlers.test.ts`
- Abandoned change does not keep an issue open → `S/server/effect-handlers.test.ts`
- Branch and worktrees removed → `S/server/effect-handlers.test.ts, and on real git W/ship-repo.e2e.test.ts`
- Unmerged work is kept → `S/server/effect-handlers.test.ts, and on real git W/ship-repo.e2e.test.ts`
- Local removal fails → `packages/shipping/tests/server/effect-handlers.test.ts`
- Unmerged unit branch is kept → `S/server/effect-handlers.test.ts, and on real git W/ship-repo.e2e.test.ts`
- Repeated clean-up → `S/server/effect-handlers.test.ts`, `W/shipping-adapters.test.ts`
- Abandon with a pull request → `S/server/effect-handlers.test.ts`
- Pull request merged unseen → `S/server/effect-handlers.test.ts`
- Abandon before any pull request → `S/server/effect-handlers.test.ts`
- Access lost during the abandon → `S/server/effect-handlers.test.ts`
- Forge unreachable during the abandon → `S/server/effect-handlers.test.ts`
- Nothing on the forge → `S/server/effect-handlers.test.ts`
- Issues listed for the Ship gate → `S/server/issues.test.ts`
- Forge unreachable → `S/server/issues.test.ts`
- CI running → `S/server/signals.test.ts`
- Approval waiting for a merge → `S/server/signals.test.ts`
- Ready and failed checks → `S/domain/reasons.test.ts`
- Pull request without checks → `S/server/signals.test.ts`
- Problem shown → `S/server/signals.test.ts`
- Returned change → `S/server/signals.test.ts`
- Invalid docs block the merge → `W/shipping-adapters.test.ts`
- Other phases are not checked → `W/shipping-adapters.test.ts`
- Refused merge is traced → `S/server/observability.test.ts`
- Token stays out of logs → `S/server/observability.test.ts`

**domain-contracts**

- Work of a merged head → `packages/repo-git/tests/git-cli.contract.test.ts`, `packages/repo-git/tests/contains-work.test.ts`
- Status with an initialised submodule → `packages/repo-git/tests/git-cli.contract.test.ts`
- Branch moved after the merge → `packages/contracts/tests/testing/forge.ts`
- Pull request lifecycle → `packages/contracts/tests/testing/forge.ts, run against the fake and both adapters`
- Pull request without checks → `packages/contracts/tests/testing/forge.ts, run against the fake and both adapters`
- Squash merge requires the expected head → `packages/contracts/tests/testing/forge.ts, run against the fake and both adapters`
- Squash merge closes the pull request → `packages/contracts/tests/testing/forge.ts, run against the fake and both adapters`
- Merged pull request cannot merge again → `packages/contracts/tests/testing/forge.ts, run against the fake and both adapters`
- Closed pull request → `packages/contracts/tests/testing/forge.ts, run against the fake and both adapters`
- Deleted branch → `packages/contracts/tests/testing/forge.ts, run against the fake and both adapters`
- Pull request from a fork → `packages/contracts/tests/ports/forge/fake.test.ts`
- Required check that has not reported → `packages/contracts/tests/ports/forge/fake.test.ts`
- Catalog is closed and complete → `packages/contracts/tests/events/catalog.test.ts`
- Payloads carry their subjects → `packages/contracts/tests/events/catalog.test.ts`
- Session activity event → `packages/contracts/tests/events/catalog.test.ts`
- Handlers switch exhaustively → `packages/contracts/tests/events/catalog.test.ts`
- Workflow outcome events → `packages/contracts/tests/events/catalog.test.ts`
- Input and routing events → `packages/contracts/tests/events/catalog.test.ts`
- Change lifecycle events → `packages/contracts/tests/events/catalog.test.ts`
- Request round events → `packages/contracts/tests/events/catalog.test.ts`
- Docs live signals → `packages/contracts/tests/events/catalog.test.ts`
- Shaping lifecycle events → `packages/contracts/tests/events/catalog.test.ts`
- Decider event with a tier move → `packages/contracts/tests/events/catalog.test.ts`
- Project removed event → `packages/contracts/tests/events/catalog.test.ts`
- Units changed event → `packages/contracts/tests/events/catalog.test.ts`
- Chat message event → `packages/contracts/tests/events/catalog.test.ts`
- Reviews changed event → `packages/contracts/tests/events/catalog.test.ts`
- Scouts changed event → `packages/contracts/tests/events/catalog.test.ts`
- Shipment changed event → `packages/contracts/tests/events/catalog.test.ts`
- Commit records message and trailers → `packages/contracts/tests/testing/git.ts`
- Nothing to commit → `packages/contracts/tests/testing/git.ts`
- Dirty status lists changed paths → `packages/contracts/tests/testing/git.ts`
- Ancestry is reported → `packages/contracts/tests/testing/git.ts`
- Paths of a commit → `packages/contracts/tests/testing/git.ts`

**forge-github**

- Branch protection marks its checks → `packages/forge/tests/github/forge-branches.test.ts`
- Ruleset adds a required check → `packages/forge/tests/github/forge-branches.test.ts`
- Rules are not readable → `packages/forge/tests/github/forge-branches.test.ts`
- Rate limit does not hide a required check → `packages/forge/tests/github/forge-branches.test.ts`
- Secondary rate limit does not hide a required check → `packages/forge/tests/github/forge-branches.test.ts`
- Rules read fails → `packages/forge/tests/github/forge-branches.test.ts`
- Branch deleted → `packages/forge/tests/github/forge-branches.test.ts`
- Branch already gone → `packages/forge/tests/github/forge-branches.test.ts`
- Protected branch → `packages/forge/tests/github/forge-branches.test.ts`
- Head without checks or statuses → `packages/forge/tests/github/forge-pulls.test.ts`
- Pull request comment and close → `packages/forge/tests/github/forge-pulls.test.ts`, `forge-writes.test.ts`
- Update without body keeps the body untouched → `packages/forge/tests/github/forge-pulls.test.ts`
- Merged state → `packages/forge/tests/github/forge.test.ts`
- Pull request from a fork → `packages/forge/tests/github/mapping.test.ts`
- Test merge commit is ignored → `packages/forge/tests/github/forge.test.ts`
- Duplicate pull request → `packages/forge/tests/github/forge-pulls.test.ts`

**forge-gitea**

- Head of a merged pull request → `packages/forge/tests/gitea/forge-pulls.test.ts`
- Head of a merged pull request is not readable → `packages/forge/tests/gitea/forge-pulls.test.ts`
- Named check is required → `packages/forge/tests/gitea/forge-branches.test.ts`
- Pattern matches several checks → `packages/forge/tests/gitea/forge-branches.test.ts`
- Pattern without a report → `packages/forge/tests/gitea/forge-branches.test.ts`
- Rate limit does not hide a required check → `packages/forge/tests/gitea/forge-branches.test.ts`
- Status check switched off → `packages/forge/tests/gitea/forge-branches.test.ts`
- Branch deleted → `packages/forge/tests/gitea/forge-branches.test.ts`
- Branch already gone → `packages/forge/tests/gitea/forge-branches.test.ts`
- Head without statuses → `packages/forge/tests/gitea/forge-pulls.test.ts`
- Warning fails the summary → `packages/forge/tests/gitea/forge-pulls.test.ts`
- Pending status → `packages/forge/tests/gitea/forge-pulls.test.ts`
- Pull request body carries the marker → `packages/forge/tests/gitea/forge-pulls.test.ts`
- Update without body keeps the body untouched → `packages/forge/tests/gitea/forge-pulls.test.ts`
- Merged state → `packages/forge/tests/gitea/forge-branches.test.ts`
- Pull request from a fork → `packages/forge/tests/gitea/mapping.test.ts`
- Duplicate pull request → `packages/forge/tests/gitea/forge-pulls.test.ts`

**change-lifecycle**

- Issues without a write → `packages/changes/tests/server/phases.test.ts`
- Nothing blocks → `packages/changes/tests/server/phases.test.ts`
- Change outside ship → `packages/changes/tests/server/phases.test.ts`
- Merge needs the Ship gate → `packages/changes/tests/server/phases.test.ts`
- Merge satisfies dependents → `packages/changes/tests/server/phases.test.ts`
- Merge and doc versions commit together → `packages/changes/tests/server/phases.test.ts and W/change-units.test.ts`
- Refused delta keeps the change open → `packages/changes/tests/server/phases.test.ts`
- Abandoned name stays taken → `packages/changes/tests/server/commands.test.ts`
- Dependent of an abandoned change → `packages/changes/tests/server/commands.test.ts`
- Abandon releases spec locks → `W/change-units.test.ts`
- Abandon during a merge → `packages/changes/tests/server/commands.test.ts`
- Back to any earlier phase → `packages/changes/tests/server/phases.test.ts`
- Forward or same phase is refused → `packages/changes/tests/server/phases.test.ts`
- Return during a merge → `packages/changes/tests/server/phases.test.ts`
- The cap raises Stuck → `packages/changes/tests/server/phases.test.ts`
- An allowing answer moves past the cap → `packages/changes/tests/server/phases.test.ts`
- An unanswered Stuck request does not move → `packages/changes/tests/server/phases.test.ts`
- Failed row leaves no Stuck request → `packages/changes/tests/server/phases.test.ts`
- Failed Stuck request leaves no row → `packages/changes/tests/server/phases.test.ts`
- Row without a request gets its request → `packages/changes/tests/server/phases.test.ts`

**durable-docs**

- Applied delta rolls back with the caller → `packages/durable-docs/tests/services/in-unit.test.ts`
- Committed apply publishes through the caller → `packages/durable-docs/tests/services/in-unit.test.ts`
- Refusal writes nothing → `packages/durable-docs/tests/services/in-unit.test.ts`
- Discard inside a unit → `packages/durable-docs/tests/services/in-unit.test.ts`

**composition-root**

- Approved gate opens a pull request in the wired app → `W/shipping.test.ts`
- Merged change in the wired app → `W/shipping.test.ts`
- Abandoned change in the wired app → `W/shipping.test.ts`
- Data directory from before the shipping migrations → `W/compose.test.ts`
- Watcher stops on dispose → `W/shipping.test.ts`

**orchestrator**

- Closed change is left alone → `packages/orchestrator/tests/server/issue-label.test.ts`
- Label that was there before stays → `packages/orchestrator/tests/server/issue-label.test.ts`
- Stop after the label was written → `packages/orchestrator/tests/server/issue-label.test.ts`
- Unavailable forge does not undo the attach → `packages/orchestrator/tests/server/issue-label.test.ts`

**ui-board**

- New waiting reason appears live → `tests/e2e/board-live.check.ts`
- Created change appears live → `tests/e2e/board-live.check.ts`
- Linked issue appears live → `tests/e2e/board-live.check.ts`
- Shipping problem appears live → `tests/e2e/board-live.check.ts`

**repo-workspace**

- Fetch of a dirty clone on another branch, Fetch with a changed origin → `packages/repo-git/tests/acceptance.e2e.test.ts`
- Damaged index needs force → `packages/repo-git/tests/acceptance.e2e.test.ts`
- Unpushed commit in a submodule → `packages/repo-git/tests/acceptance.e2e.test.ts`
- Submodule that is not initialised → `packages/repo-git/tests/acceptance.e2e.test.ts`
- Unsaved work in an ignored submodule → `packages/repo-git/tests/acceptance.e2e.test.ts`
- Unreadable worktree needs force → `packages/repo-git/tests/acceptance.e2e.test.ts`
- Worktree folder deleted by hand → `packages/repo-git/tests/acceptance.e2e.test.ts`
- Replacement refs do not hide a commit → `packages/repo-git/tests/git-cli.contract.test.ts`

**units-and-evidence**

- Worktree with a submodule is kept → `tests/web/composition/units-adapters.test.ts`, `packages/units/tests/server/evidence-commands.test.ts`

**ui-connections-projects**

- No agent probes, Git below the minimum → `tests/web/environment/environment.test.ts`
