# Clone with progress and cancel Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Adding a project shows live clone progress and can be cancelled, through `GitPort.clone` options and throttled `project.clone-*` events.

**Architecture:** The port gets optional `{ signal, onProgress }`. The git CLI adapter streams stderr, parses `--progress` lines and kills git on abort. `ProjectClones` throttles progress at 250 ms and publishes events via `publishAfterCommit`; the fake mirrors the port behaviour.

**Tech Stack:** TypeScript, Bun (`bun test`), `@livespec/contracts`, `@livespec/repo-git`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `CloneProgress` | new | `{ readonly phase: "counting" \| "receiving" \| "resolving"; readonly percent: number }` (integer 0..100), exported from `@livespec/contracts` | public |
| `CloneOptions` | new | `{ readonly signal?: AbortSignal; readonly onProgress?: (p: CloneProgress) => void }` | public |
| `GitPort.clone` | modified | `clone(url: string, dir: string, auth?: GitAuth, opts?: CloneOptions): G<void>`; abort → `err(domainError("failed", msg, { cancelled: true }))` | public |
| `project.clone-progress` | new | `EventPayloads["project.clone-progress"] = { repo: RepoRef; phase: CloneProgress["phase"]; percent: number }` | public |
| `project.clone-finished` | new | `EventPayloads["project.clone-finished"] = { repo: RepoRef; outcome: "succeeded" \| "failed" \| "cancelled" }` | public |
| `CommandRunner` options | modified | adds `signal?: AbortSignal`, `onStderr?: (chunk: string) => void`; `CommandResult` adds `aborted?: boolean` | no |
| `ExecOptions` | modified | adds `signal?`, `onStderr?` | no |
| `createProgressParser` | new | `createProgressParser(onProgress): { push(chunk: string): void }` in `git-cli/clone-progress.ts` | no |
| `RepoWorkspaceDeps` | modified | adds `bus?: EventBus`, `clock?: Clock`, `ids?: IdGenerator`, `schedule?: (fn: () => void, ms: number) => () => void` | public |
| `openProject` options | modified | `{ url: string; auth?: GitAuth; signal?: AbortSignal; events?: { projectId: ProjectId; host: string } }` | public |
| `createProgressThrottle` | new | `{ push(p: CloneProgress): void; flush(): Promise<void>; close(): void }` in `workspace/clone-events.ts`, interval 250 ms | no |

---

## Task 1: Contracts: events and GitPort clone signature — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

Files: `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`, `packages/contracts/src/ports/git/port.ts`, `packages/contracts/src/ports/git/fake.ts`, `packages/contracts/src/ports/git/fake.test.ts`, `packages/contracts/src/testing/git.ts` (the root index already re-exports `ports/git/port.ts`)

- [ ] **Step 1:** Failing test in `catalog.test.ts`: samples for both events and `EVENT_TYPES` length 32 (update the sample map, the order list and the count at `catalog.test.ts` lines 118-151).
- [ ] **Step 2:** Add payloads and the two `EVENT_TYPE_KEYS` entries; run `bun test packages/contracts/src/events`.
- [ ] **Step 3:** Add `CloneProgress`, `CloneOptions` and the fourth `clone` argument in `port.ts`; export from the root index.
- [ ] **Step 4:** In `testing/git.ts` add contract cases: progress (integer 0..100, known phases, non-decreasing per phase, last is `resolving` 100 when `onProgress` given), already-aborted signal (`failed`, `details.cancelled`, dir missing), clone after cancel works.
- [ ] **Step 5:** Failing fake test, then implement in `InMemoryGit`: control hook `scriptCloneProgress(url, percents[])`, `holdClone(url)` returning a release function; `clone` reports scripted values (default `[100]`) as `receiving` then `resolving` 100, checks `signal.aborted` before and after the hold, and on abort creates no directory entry.
- [ ] **Step 6:** Run `bun test packages/contracts`; commit `feat(contracts): clone progress and cancel on GitPort, clone events`.

---

## Task 2: Git CLI adapter: progress and cancel — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** Task 1

Files: `packages/repo-git/src/git-cli/clone-progress.ts` (+ `.test.ts`), `packages/repo-git/src/git-cli/runner.ts`, `packages/repo-git/src/git-cli/runner.test.ts`, `packages/repo-git/src/git-cli/exec.ts`, `packages/repo-git/src/git-cli/git-cli.ts`, `packages/repo-git/test/git-cli.test.ts`, `packages/repo-git/test/support/recording.ts` (if a streaming fake runner is needed)

- [ ] **Step 1:** Failing parser tests: `\r`-separated lines, chunk split inside a line, optional `remote: ` prefix stripped, phases (`Counting`/`Compressing` → counting, `Receiving` → receiving, `Resolving` → resolving), lines without a percent (`Enumerating objects: 20, done.`) and unknown lines (`Updating files: 50%`) ignored, emit only on change, and a report that would lower the percent inside its phase (Counting 100 then Compressing 0) is suppressed so percents never decrease within a phase.
- [ ] **Step 2:** Implement `createProgressParser`; tests green.
- [ ] **Step 3:** Failing runner tests with a never-ending child: abort sends SIGTERM then SIGKILL after the grace period and returns `aborted: true`; `onStderr` receives chunks while the full stderr is still returned. Implement in `bunCommandRunner` (read stderr as a stream; reuse the abandon timer).
- [ ] **Step 4:** `GitExec.raw` forwards `signal`/`onStderr` and returns a `failed` error with `details.cancelled = true` when `aborted`; an already-aborted signal returns it before spawning.
- [ ] **Step 5:** Failing `GitCli.clone` tests (recording/fake runner): `--progress` added only with `onProgress`; token absent from args and reports; stderr text never forwarded raw; a missing final line → adapter reports `resolving` 100 on success; cancel removes a directory the call created; a pre-existing (empty) directory is kept but emptied of everything git wrote, including `.git`; removal retries briefly while an orphaned child may still write; the forced final `resolving` 100 is skipped when 100 was already the last report. Implement.
- [ ] **Step 6:** Real-git test: clone a local repo with `onProgress` (valid reports, last `resolving` 100); abort during clone (use a large generated repo or a hanging `file://` fetch via a wrapper runner) leaves no directory and no child process.
- [ ] **Step 7:** Run `bun test packages/repo-git/test/git-cli.contract.test.ts packages/repo-git/test/git-cli.test.ts packages/repo-git/src/git-cli`; commit `feat(repo-git): git clone progress and cancel`.

---

## Task 3: Workspace service: clone events — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

Files: `packages/repo-git/src/workspace/clone-events.ts` (+ `.test.ts`), `packages/repo-git/src/workspace/project-clones.ts`, `packages/repo-git/src/workspace/repo-workspace.ts`, `packages/repo-git/src/workspace/repo-workspace.test.ts`, `packages/repo-git/test/git-cli.test.ts`

- [ ] **Step 1:** Failing throttle tests with a manual `schedule`: twenty pushes in one window → one publish, the pending newest value is published at window end and by `flush`, `close` stops everything.
- [ ] **Step 2:** Implement `createProgressThrottle` (same push/flush/close semantics as `verify/throttle.ts`).
- [ ] **Step 3:** Failing service tests against `InMemoryGit` + `InMemoryEventBus`: success events end `resolving` 100 then `succeeded`; payload `repo` is `{ host, owner, name }`; wrong token → `failed` finish; reuse and refused URL publish nothing; no bus or no `events` publishes nothing; cancel (before and held) → `cancelled` finish last, `details.cancelled`, no directory, retry works; cancel with only `signal`; late abort changes nothing; failing bus logged at `warn`, result unchanged.
- [ ] **Step 4:** Extend `RepoWorkspaceDeps` (`schedule` defaults to `setTimeout`) and `openProject` options; in `ProjectClones.#prepare` pass `{ signal, onProgress }` to `git.clone`, publish via `publishAfterCommit`, flush the throttle before the finish event, map `details.cancelled` to `cancelled`. Order of checks: refusal, then reuse, then abort; check the signal again after the per-clone queue wait and before the clone call. A hung bus delays the return of `openProject` only by the awaited flush (noted in design Risks).
- [ ] **Step 5:** Git CLI end-to-end case in `git-cli.test.ts`: open a project with events over the authenticated test server; no token in any event, log or span.
- [ ] **Step 6:** Run `bun test packages/repo-git`; commit `feat(repo-git): publish clone progress and finish events`.

---

## Task 4: Docs and gate — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** Task 2, Task 3

Files: `packages/repo-git/src/index.ts`, `packages/repo-git/src/workspace/boundary.test.ts`, `packages/repo-git/README.md`

- [ ] **Step 1:** Confirm `RepoWorkspaceDeps` is exported with its new fields and the boundary test still passes (service sources must not import `git-cli`; the parser stays under `git-cli/`); add a short progress and cancel note to `packages/repo-git/README.md`.
- [ ] **Step 2:** Run `bun run check`; fix only what this change broke.
- [ ] **Step 3:** Commit `chore(repo-git): export clone types`.

Plan dependencies mirror tasks.md (Task 2 after 1; Task 3 after 1 and 2, because its end-to-end cases use the adapter; Task 4 after 2 and 3); none dropped.

---

## Scenario → test

repo-workspace:
- Service is built from ports → existing `repo-workspace.test.ts` (kept, with `InMemoryGit`)
- Service without an event bus still clones → Task 3 Step 3 (no bus case)
- Service does not import the adapter → `workspace/boundary.test.ts`
- Progress ends at 100 on success → Task 3 Step 3 (success events)
- Progress is throttled → Task 3 Step 1 and Step 3 (manual `schedule`)
- Success without a final git line still ends at 100 → Task 2 Step 5 and Task 3 Step 3
- Failed clone is reported → Task 3 Step 3 (wrong token)
- Payload names the repository → Task 3 Step 3 (payload `repo`)
- Reuse and refusal publish nothing → Task 3 Step 3
- Failing bus does not fail the clone → Task 3 Step 3
- Cancelled clone leaves no directory → Task 2 Step 6 and Task 3 Step 3
- Abort before the call → Task 3 Step 3
- Cancelled clone can be retried → Task 3 Step 3
- Late abort changes nothing → Task 3 Step 3
- Cancel works without events → Task 3 Step 3
- Existing directory survives a cancel → Task 2 Step 5
- Real clone reports ordered progress → Task 2 Step 6
- Progress lines are parsed from carriage-return output → Task 2 Step 1
- Abort kills the process → Task 2 Step 3
- Token stays out of progress → Task 2 Step 5 and Task 3 Step 5

domain-contracts:
- Catalog is closed and complete / Payloads carry their subjects → Task 1 Step 1
- Clone reports progress → Task 1 Step 4 (contract suite, run on fake and adapter)
- Clone is cancelled → Task 1 Step 4
- Clone progress can be scripted → Task 1 Step 5 (`fake.test.ts`)
- Clone can be held for a cancel → Task 1 Step 5 (`fake.test.ts`)
