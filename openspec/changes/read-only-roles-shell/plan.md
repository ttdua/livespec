# Read-only Roles Sandbox Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** No session of a read-only role can change a project file through any tool or shell command, while reviewers and verifiers can still build and test.

**Architecture:** The pool prepares a scratch folder per read-only session (with a working copy for reviewers and verifiers) and puts a `SessionConfinement` on the request. The ACP adapter starts the agent through `sandbox-exec` or `bwrap` from that confinement. The pool removes the folder when the session ends and sweeps leftovers at start.

**Tech Stack:** TypeScript on Bun 1.5, `bun:test`, system `git`, `/bin/cp`, `sandbox-exec` (macOS), `bwrap` (Linux), go-task, GitHub Actions.

## Global Constraints

- Follow `AGENTS.md`: tests live in `packages/<name>/tests/`, never under `src/`; test first; exact versions; no new package dependency.
- Read and apply the `coding-standards` skill. No lint suppression in production code. No comment in production code except JSDoc that tells the caller what a declaration does (owner decision #275, in force since 2026-12-23): the reasons live in `design.md`, in names and in tests, and debt in an issue.
- Logs and warnings name steps, codes and session ids. They never hold environment values, tokens or agent output beyond the check's first stderr line (200 characters).
- Every path handed to the sandbox is absolute and real. Paths are arguments, never profile text.
- Nothing the daemon does on an agent-written folder may follow a symbolic link.
- `SessionRecord.cwd` stays the real checkout. No database migration.
- Commit after each task with a Conventional Commit in scope `session-pool`, `repo-workspace`, `role-prompts` or `ci-pipeline`.

## Review Focus

- Paths with spaces and non-ASCII letters (`Application Support`) lock and copy correctly → Task 6.
- Overlapping locked paths (data directory inside the projects root, or the reverse) keep only the scratch folder writable → Task 1 (arguments), Task 6 (behaviour).
- A checkout with file names starting with `-`, broken links or a socket still copies → Task 2.
- An agent command that does not exist still fails the launch, although the wrapper itself starts → Task 1.
- A session that ends while its scratch folder still has files being written is removed or left for the sweep, never a crash → Task 4.

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `SessionConfinement` (`@livespec/contracts`) | new | `{ readonly lockedPaths: readonly string[]; readonly scratch: string; readonly tmp: string }` | yes |
| `CreateSessionRequest` (`@livespec/contracts`) | modified | adds `readonly confinement?: SessionConfinement` | yes |
| `AgentSandbox` (`session-pool/src/sandbox/sandbox.ts`) | new | `{ check(): Promise<SandboxCheck>` (never rejects) `; wrap(a: AgentCommand, c: SessionConfinement): AgentCommand }` with `SandboxCheck = { ok: true } \| { ok: false; reason: string }` and `AgentCommand = { readonly command: string; readonly args: readonly string[] }` | no |
| `createAgentSandbox` (`@livespec/session-pool/acp`) | new | `(o?: { platform?: NodeJS.Platform; which?(name: string): string \| null; run?: SandboxRunner }) => AgentSandbox`, `SandboxRunner = (a: AgentCommand & { cwd: string }) => Promise<{ code: number \| null; stderr: string }>` | no |
| `isLockingConfinement` (`session-pool/src/sandbox/confinement.ts`) | new (added in the Task 1 review: a confinement that locks nothing must be refused too) | `(c: SessionConfinement) => boolean`: at least one locked path; every path absolute; the scratch folder neither equals nor contains a locked path; `tmp` inside the scratch folder | no |
| `AcpAgentSessionsDeps` | modified | adds `readonly sandbox: Pick<AgentSandbox, "wrap">` | no |
| `CheckoutCopier` (`@livespec/repo-git`) | new | `{ copy(from: string, to: string): Async<void, "failed" \| "moved"> }` | no |
| `createCheckoutCopier` (`@livespec/repo-git`) | new | `(o?: { exec?: ExecConfig; copyFiles?: CopyFiles }) => CheckoutCopier`, `CopyFiles = (from: string, to: string, names: readonly string[]) => Promise<CopyOutcome>`, `CopyOutcome = { ok: boolean; exitCode?; timedOut? }` (changed in the final review: a failure names a safe cause) | no |
| `SessionScratch` (`session-pool/src/scratch/session-scratch.ts`) | new | `{ prepare(s: ScratchOwner): Async<ScratchPlace, "scratch-failed">; reopen(s: ScratchOwner): Async<ScratchPlace, "scratch-failed">; remove(id: SessionId): Promise<void>; sweep(keep: (id: SessionId) => Promise<boolean>): Promise<void> }`, `ScratchOwner = Pick<SessionRecord, "id" \| "role" \| "cwd">`, `ScratchPlace = { readonly cwd: string; readonly confinement: SessionConfinement }`. No method rejects | no |
| `createSessionScratch` (`@livespec/session-pool/server`) | new | `(d: { roots(): Promise<readonly string[]>; dataDir: string; copyCheckout(from: string, to: string): Async<void, string>; logger: Logger }) => SessionScratch` | no |
| `SessionPoolDeps` | modified | adds `readonly sandbox: Pick<AgentSandbox, "check">` and `readonly scratch: SessionScratch` | no |
| `AppAdapters` (`apps/web`) | modified | adds `dataDir?: string`, `agentSandbox?: AgentSandbox`, `sessionScratch?: SessionScratch` | no |
| `sandboxCommand` (`session-pool/src/sandbox/command.ts`) | new | `(platform: "darwin" \| "linux", a: AgentCommand, c: SessionConfinement, bwrap: string) => AgentCommand` | no |
| `rootOf`, `installationId` (`scratch/paths.ts`), `createLocator` (`scratch/real-location.ts`), `removeTree` (`scratch/remove-tree.ts`) | new | signatures in Task 4; `lockedPaths` was removed in the final review, because resolving the roots a second time could follow a link changed in between: the locked list comes from the remembered real locations | no |
| `Launch` (`server/launch-decision.ts`) | modified | adds `readonly blocked?: string` | no |
| `LaunchDecisions` | modified | adds `warnedSandbox(s: SessionId): boolean`, `markWarnedSandbox(s: SessionId): void` | no |
| `assemble` (`server/assemble.ts`) | modified | `Target` adds `readonly place: { readonly cwd: string; readonly confinement?: SessionConfinement }` | no |
| `PoolCore` | modified | adds `readonly stopping: Set<SessionId>`, `readonly launched: Set<SessionId>` (ids moved to `starting` in this run), `readonly removals: Removals` (from `createRemovals(logger)`, which logs a rejection) with `Removals = { track(p: Promise<void>): void; idle(): Promise<void> }` | no |
| `passThroughSandbox`, `recordingScratch` (`@livespec/session-pool/fakes`) | new | shapes in Tasks 1 and 4 | no |
| Task `ci:macos-paths` and `scripts/macos-paths.sh` | new | `scripts/macos-paths.sh <base sha> <head sha>` prints `macos=true` or `macos=false` | no |
| Scratch layout on disk | new | `<root>/.livespec/<first 8 hex of sha256(real data dir)>/<session id>/{tmp,work}` | no |
| `PROMPT_SET_VERSION` | modified | `2` | no |
| `SessionStarts` (`session-pool/src/acp/session-starts.ts`), `openAgent` (`session-pool/src/server/opening.ts`), `PoolCore.opening: Set<SessionId>` | new (Task 9 review) | keep the agents that are still starting, so that a close can end them | no |
| `RunOptions` (`repo-git/src/git-cli/runner.ts`) | modified | adds `readonly hooksPath?: string`; absent means no hooks | no |
| `PI_ACP_TEST_START_TIMEOUT_MS` | new | test-only variable of `pi-acp`, milliseconds | no |
| `.github/workflows/ci.yml` | new | jobs `changes`, `test-macos`, `ci-ok` on `pull_request` | no |

---

## Task 1: Sandbox and adapter — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/agent-session/port.ts`, `packages/contracts/src/index.ts` (if types are listed there), `packages/contracts/tests/ports/agent-session/fake.test.ts`
- Create: `packages/session-pool/src/sandbox/{command,check,sandbox}.ts`
- Modify: `packages/session-pool/src/acp/{adapter,index}.ts`
- Modify: `apps/web/src/lib/server/composition/wire-sessions.ts` (pass `createAgentSandbox()`)
- Create: `packages/session-pool/tests/sandbox/{command,check}.test.ts`, `packages/session-pool/tests/fakes/agent-sandbox.ts`
- Modify: `packages/session-pool/tests/acp/{test-support,adapter.test,fixtures.test,permissions.test}.ts`, `packages/session-pool/tests/fakes/index.ts`, `packages/session-pool/tests/acp/smoke/agents.smoke.test.ts` (new dependency only)

- [ ] **Step 1:** Write `fake.test.ts` › "Confinement is recorded": create a `scout` session with the spec's values and expect `requestOf(id)?.confinement` to equal them; create a second without one and expect `ok`. Run `task lint:types`; it fails (`bun test` does not type-check). Add `SessionConfinement` and the optional field with a doc comment that says the paths must be real. Run both `task lint:types` and `bun test packages/contracts/tests/ports/agent-session`: pass.
- [ ] **Step 2:** Write `command.test.ts` for `sandboxCommand(platform: "darwin" | "linux", a: AgentCommand, c: SessionConfinement, bwrap: string): AgentCommand`. Use locked `["/u/x/projects", "/u/x/projects/data"]` and scratch `/u/x/projects/.livespec/i/s`.
  - darwin: command is `/usr/bin/sandbox-exec`; the last arguments are the agent's command and arguments unchanged; the profile text contains no path but `/bin/ps`; every path appears only in a `-D` argument.
  - darwin profile order: `(allow default)`, then `deny file-write*` with one `subpath` per locked path, then `allow file-write*` with the scratch `subpath`, then `deny file-write-unlink` with a `literal` for the scratch folder and for `/u/x` and `/u`, then `(allow process-exec (with no-sandbox) (literal "/bin/ps"))`.
  - linux: exactly `--unshare-user --unshare-pid --dev-bind / / --proc /proc --bind /u /u --bind /u/x /u/x --ro-bind /u/x/projects /u/x/projects --ro-bind /u/x/projects/data /u/x/projects/data --bind <scratch> <scratch> --cap-drop ALL --die-with-parent -- <command> <args>`.
  - `--unshare-user` was added in the Task 1 review: ordinary installs already get their own user namespace, and a set-uid `bwrap` would not, which could leave the daemon's `/proc/<pid>/root` writable. It fails closed where namespaces are forbidden. `--unshare-pid --proc /proc` was added in the Task 4 review, so that no process outlives its session.
  - An ancestor that lies inside another locked path is not bound again, because that would make it writable. `/` is never bound as an ancestor. Locked paths are ordered shallow to deep whatever the input order.
- [ ] **Step 3:** Run `bun test packages/session-pool/tests/sandbox`; fails. Implement `src/sandbox/command.ts` as a pure function. Pass.
- [ ] **Step 4:** Write `check.test.ts` against `createAgentSandbox({ platform, which, run })`:
  - "Linux without bwrap": `which` gives `null` → `{ ok: false, reason: "bwrap is not installed" }`, `run` not called.
  - "Unsupported platform": `win32` → reason `sandboxes are not supported on win32`.
  - "Sandbox that does not lock": `run` writes both probe files → reason `the sandbox did not lock a folder`.
  - The scratch write missing → reason starts with `the sandbox did not start` and holds the first stderr line, cut to 200 characters. A `run` that rejects gives the same reason without stderr, and so does a probe folder that cannot be made: `check` never rejects.
  - "Fixed host is noticed": fail, then pass, then a third call → `run` called twice. Two concurrent calls share one run.
- [ ] **Step 5:** Implement `check.ts` and `sandbox.ts`. The check makes a temporary folder, takes its `realpath` (macOS temporary folders are behind a link), with `locked/` and `scratch/`, runs `/bin/sh -c 'echo x > "$1/probe"; echo x > "$2/probe"' sh <locked> <scratch>` through `wrap`, looks at the two files and removes the folder. The default runner uses `Bun.spawn` and kills after 10 s. Pass.
- [ ] **Step 6:** Add the fakes: `passThroughSandbox(): AgentSandbox & { wrapped: SessionConfinement[]; result: SandboxCheck }`; `wrap` records and returns the command unchanged, `check` returns `result` (default ok). The adapter rig uses it, and its `request()` adds a confinement under `dir` when the role is read-only and none is given.
- [ ] **Step 7:** Write adapter tests:
  - "Missing confinement is refused": drop the property from the built request (`const { confinement: _, ...bare } = r.request(...)`); `create` and `resume` of it as a `reviewer` → code `unavailable`, `r.spawned` empty.
  - "Resumed session is sandboxed": resume a `scout`; `wrapped` holds its confinement.
  - "Writing roles are not sandboxed": `implementer` → `wrapped` empty, `TMPDIR` as in the daemon's environment.
  - "Temporary files go to the scratch folder" (environment part): a `scout` with daemon `TMPDIR=/x` → `TMPDIR`, `TMP` and `TEMP` equal `confinement.tmp`.
  - An agent command that does not exist, wrapped as `/usr/bin/env <missing>` by a local sandbox fake → `create` fails and no process is left.
- [ ] **Step 8:** Implement in `adapter.ts` › `launch`: for `READ_ONLY_ROLES`, refuse without a confinement, else spawn `deps.sandbox.wrap(...)` with the three variables on top of the profile's. Export `createAgentSandbox` and the types from `src/acp/index.ts`. Pass it in `wire-sessions.ts`. Until Task 5 lands, the app refuses read-only sessions; that is the intended closed default.
Give the smoke test's reviewer request a confinement so that it still opens; Task 7 finishes that test.
- [ ] **Step 9:** Run `bun test packages/session-pool packages/contracts tests/web` and `task lint`. All pass. Commit `feat(session-pool): start read-only sessions in an OS sandbox`.

---

## Task 2: Working copy of a checkout — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/repo-git/src/checkout-copy/{copier,copy-files}.ts`
- Modify: `packages/repo-git/src/index.ts`
- Test: `packages/repo-git/tests/checkout-copy.test.ts` (real git, helpers of `tests/support/temp.ts`)

- [ ] **Step 1:** Write the tests, named after the spec's scenarios, on a clone with `.worktrees/add-login`:
  - "Copy shows the same state": one commit, one staged, one unstaged, one untracked and one ignored file. `git status --porcelain=v1 --branch` and `git log --format=%H` are equal in both, the ignored file exists, and `info/exclude` is equal. Repeat the status comparison on a main clone whose `main` tracks `origin/main`.
  - "Copy is writable and separate": in the copy, `add`, `commit` and `checkout -b x` work. `git for-each-ref` and the status of the source are unchanged. Every file under the copy's `.git/objects` has `nlink` 1. "Push from the copy": `git push origin HEAD` fails with `disabled` and the remote's refs are unchanged.
  - "Later commits do not reach the copy" and "Change removed during a review" (remove the worktree and branch, expire the reflogs, `git prune --expire=now`; then `git log` and `git diff main...HEAD` work).
  - "Main clone with worktrees": no `.worktrees` in the copy. "Detached checkout": `git symbolic-ref -q HEAD` fails and `rev-parse HEAD` is equal.
  - Names: a file called `-x`, a broken link and a folder with a space are copied, and links stay links. A UNIX socket in the checkout does not fail the copy. A checkout that holds only `.git` copies.
- [ ] **Step 2:** Run `bun test packages/repo-git/tests/checkout-copy.test.ts`; fails. Implement:
  - `copy-files.ts`: `/bin/cp -cRp ./<name>… <to>/` on macOS and `/bin/cp -a --reflink=auto` on Linux, with `cwd` the source, own process group and a 10 minute limit; not run when there are no names.
  - `copier.ts`, on `GitExec` with a 10 minute local timeout: read `HEAD` (symbolic ref and sha) and the common git directory; build in `<to>.partial`; `git clone --mirror --no-hardlinks <common dir> <to>.partial/.git`; set `core.bare` false, `remote.origin.url` to the source's, `remote.origin.pushurl` to `disabled://agents-cannot-push`, `remote.origin.fetch` to `+refs/heads/*:refs/remotes/origin/*`, unset `remote.origin.mirror`, and copy `branch.<current>.remote` and `.merge` when set; point `HEAD`; copy the index named by `git rev-parse --git-path index` in the checkout (when present) and the common directory's `info/exclude`; read `HEAD` again; rename to `<to>`.
- [ ] **Step 3:** Write "Checkout moves during the copy" (an injected `copyFiles` commits in the source on the first call only → `ok`, the copy has the new commit and its file), "Checkout never settles" (commits on each call → code `moved`, `copyFiles` called 3 times), and "Copy error" (`copyFiles` gives `ok: false` → code `failed`). In both failures neither `<to>` nor `<to>.partial` exists.
- [ ] **Step 4:** Implement the three tries and the removal of the partial folder on every failure. Error messages name the step (`read head`, `copy files`, `copy git data`) and hold no path. Run the tests and `task lint`; pass. Commit `feat(repo-workspace): copy a checkout with its own git state`.

---

## Task 3: Role prompts — implements 3

**Covers:** 3.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/prompts/src/role/roles.ts`, `packages/prompts/src/version.ts`
- Test: `packages/prompts/tests/role/render-role-prompt.test.ts`, `packages/prompts/tests/{task/render-task-packet,phase/render-phase-entry,fingerprint}.test.ts`

- [ ] **Step 1:** Write "Read-only roles know what is locked" with the spec's strings. Change the literal `v1` and `version="1"` expectations to 2. Run `bun test packages/prompts`; fails.
- [ ] **Step 2:** Append to the `shaping` and `scout` sections: "Project files are locked: a command that writes to them fails. Put temporary files under `$TMPDIR`; they are deleted when the session ends."
- [ ] **Step 3:** Append to the `reviewer` and `verifier` sections: "You work in a disposable copy of the checkout, so builds and tests may write there. It stays at the state it was made from and is deleted when the session ends. A write refused outside the copy comes from the sandbox and is not a defect."
- [ ] **Step 4:** Set `PROMPT_SET_VERSION` to 2 and record the fingerprint the test prints as entry 2, keeping entry 1. Run `bun test packages/prompts tests/repo/prompts-entries.test.ts`; pass. Commit `feat(role-prompts): tell read-only roles what is locked`.

---

## Task 4: Session scratch folders — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/session-pool/src/scratch/{paths,remove-tree,session-scratch}.ts`
- Modify: `packages/session-pool/src/server/index.ts`
- Create: `packages/session-pool/tests/fakes/session-scratch.ts`; modify `packages/session-pool/tests/fakes/index.ts`
- Test: `packages/session-pool/tests/scratch/{paths,remove-tree,session-scratch}.test.ts`

- [ ] **Step 1:** Write `paths.test.ts`:
  - `lockedPaths(roots: readonly string[], dataDir: string): Promise<readonly string[]>`: "Project under an earlier root" (both roots are returned), "Root given through a symbolic link" (the real path is returned), a missing path is left out, duplicates are returned once.
  - `rootOf(checkout: string, realRoots: readonly string[]): string | undefined`: the deepest root that holds the checkout; `/p` does not hold `/pq/x`; none → `undefined`.
  - `installationId(realDataDir: string): string`: 8 hex characters, different for two directories.
- [ ] **Step 2:** Implement `paths.ts`; pass.
- [ ] **Step 3:** Write `remove-tree.test.ts` for `removeTree(path: string): Promise<void>`: "Read-only files are removed"; "Links are not followed" (outside folder keeps its file and mode `0555`); `path` itself a link → only the link goes; a missing path is fine; two calls at once on the same tree both resolve (`ENOENT` during the walk is ignored). Implement with a walk that uses `lstat`, adds owner write permission to real folders only, then calls `rm` recursively. Pass.
- [ ] **Step 4:** Write `session-scratch.test.ts` on real temporary folders with a recording `copyCheckout` that makes `to/.git/info`:
  - `prepare` for a `scout`: `cwd` is the checkout ("Scout reads the real checkout"), `tmp` exists with mode `0700`, no `work`, `copyCheckout` not called, `lockedPaths` hold root and data directory.
  - `prepare` for a `reviewer` and a `verifier`: `cwd` is `<scratch>/work`, and `copyCheckout` got the real checkout.
  - "Checkout outside the roots" → `scratch-failed`, nothing created. A failing `copyCheckout` → `scratch-failed` with its message, and the session's folder is gone. A `roots` or `copyCheckout` that rejects → `scratch-failed` as well, from `prepare` and `reopen`.
  - `reopen`: "Same copy after a restart" (same `cwd`, no copy call); "Session from before the upgrade" (`scout` without a folder → made); "Missing copy" and "Copy replaced by a link" → `scratch-failed`. The link cases are: `work` a link, `work/.git` a link, `work/.git` a file, `work/.git/info/exclude` a link, `work/.git/commondir` present. `tmp` replaced by a link is unlinked and made again.
  - `reopen` still finds the folder after a deeper root was added.
  - `remove`: the folder is gone; a second call is fine; a removal that fails logs `session scratch not removed` with the session id and resolves.
  - `sweep`: "Leftover of a crash", "Two daemons share a projects root" (another installation's folder stays), a file and a link in the installation folder are left alone, and a `keep` that rejects keeps that folder and goes on with the rest.
- [ ] **Step 5:** Implement `session-scratch.ts`. `reopen` and `remove` look for `<root>/.livespec/<installation>/<id>` under every locked root. Log the copy duration at `info`. The copy cannot be cancelled; that limit is recorded in `design.md` under Risks, not in the code.
- [ ] **Step 6:** Add the fake `recordingScratch()`: `prepare` and `reopen` return the session's `cwd` (or `<cwd>/.copy` for reviewers and verifiers) with a fixed confinement; it records all calls, has a settable `failure`, and lets a test hold `prepare` and `remove`. Run `bun test packages/session-pool/tests/scratch` and `task lint`; pass. Commit `feat(session-pool): scratch folders for read-only sessions`.

---

## Task 5: Session pool and wiring — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2, Task 4

**Files:**
- Modify: `packages/session-pool/src/server/{deps,context,pool,launch,launch-decision,launch-decisions,assemble,recovery,ending,lifecycle}.ts`
- Create: `packages/session-pool/src/server/removals.ts`
- Modify: `packages/session-pool/tests/testing/testbed.ts`
- Test: `packages/session-pool/tests/server/{launch,assemble,recovery,lifecycle,updates}.test.ts`
- Modify: `apps/web/src/lib/server/composition/{wire,wire-sessions,compose}.ts`, `tests/web/support/sessions.ts`
- Test: `tests/web/composition/sessions.test.ts`

- [ ] **Step 1:** Add `sandbox` and `scratch` to `SessionPoolDeps`, and the two fakes to the test bed (reachable as `bed.sandbox` and `bed.scratch`, shared through `continueFrom`).
- [ ] **Step 2:** Write in `launch.test.ts`: "Host without a sandbox keeps a reviewer pending" and "Host without a sandbox still runs writing roles", with the spec's reason and counts. Fail. Implement: `decideLaunch` asks `sandbox.check()` first for read-only roles and answers `{ decided: undefined, leftOut: [], blocked: reason }`. `launch.ts` adds one warning `read-only roles cannot run here: <reason>` per session, remembered in `LaunchDecisions` next to the existing read-only mark. Pass.
- [ ] **Step 3:** Write "Reviewer works in its copy" in `assemble.test.ts`; in `launch.test.ts`, "Copy error" (`prepare` fails → `failed`, `session.ended` with `failed`, one warning `session folder not ready: <message>`, port not called) and "Stopped during the copy" (hold `prepare`, stop, release → `closed`, `bed.port.requestOf(id)` is `undefined`, folder removed). Fail. Implement: `stopSession` adds the id to `core.stopping` before `serial.run` and deletes it when done. `startAgent` calls `scratch.prepare` for read-only roles after the session is `starting`, then returns `"served"` without assembling or creating when the id is in `core.stopping` or the pool is disposed; the queued stop then closes the session. `assemble` takes the place (`{ cwd, confinement? }`) and uses it for the request and `worktreeDir`. Pass.
- [ ] **Step 4:** Write in `recovery.test.ts`: "Resume without a working sandbox", "Missing copy" (`reopen` fails → `failed`, warning, unread Inputs kept), "Same copy after a restart" (the resume request has the copy as `cwd` and the confinement), and "Launch during the start" (open without an origin; `bed.origin.set(ORIGIN)` and wait until `prepare` is held; call `recover` without awaiting it and wait until `listByStates` has returned the row as `starting`; release `prepare`, then await `recover` → `idle`, one session in the task, one `create`, no `resume`), the same with a stop issued after `recover` has listed the row and before `prepare` is released (→ `closed`, no successor, no `create`), and a `keep` test: a session opened after the sweep began is kept. Fail. Implement: inside each serial run, `recoverSessions` reads the row again and skips it when it is `closed`, `failed` or in `core.launched`, to which `launchSession` adds the id just before it moves the session to `starting`. In `resumeOne`: check, then `reopen`, then `assemble`; a failure appends the warning before `failResume`. Pass.
- [ ] **Step 5:** Write "Removed at the end" in `lifecycle.test.ts` and `updates.test.ts` for stop, agent exit and failed launch, plus: stopping does not wait for a held removal, `dispose` does, and an `implementer` causes no removal. Fail. Implement `removals.ts` as `{ track(p: Promise<void>): void; idle(): Promise<void> }` on `PoolCore`. `endSession` tracks `scratch.remove(rec.id)` for read-only roles after the state is stored. `dispose` awaits `removals.idle()` last. `recoverSessions` tracks `scratch.sweep(keep)` without waiting; `keep` reads the row and is false for unknown, `closed` and `failed`. Pass.
- [ ] **Step 6:** Write in `tests/web/composition/sessions.test.ts`: on a temporary data directory and projects root with a passing sandbox fake and scripted agent sessions, a scout session's request has a confinement whose `lockedPaths` hold the real projects root and data directory, its scratch folder exists while it is open, and it is gone after the session is closed and the app disposed. Fail.
- [ ] **Step 7:** Wire: `compose.ts` passes `dataDir: config.dataDir`. `bindSessions` makes one `AgentSandbox` for adapter and pool. `roots` is the app setting `projectsRoot` plus `dirname(dirname(clonePath))` of every listed project. `copyCheckout` is `createCheckoutCopier().copy`. Without `dataDir` and without `sessionScratch`, `prepare` and `reopen` answer `scratch-failed` with `no data directory`. `tests/web/support/sessions.ts` passes the sandbox fake by default, and the scratch fake only when `extra.dataDir` is absent. Pass.
- [ ] **Step 8:** Run `bun test packages/session-pool tests/web` and `task lint`; pass. Commit `feat(session-pool): run read-only sessions from scratch folders`.

---

## Task 6: Real sandbox tests and CI — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `tests/os/sandbox.os.ts`, `.github/workflows/ci.yml`, `scripts/macos-paths.sh`
- Modify: `Taskfile.yml`, `tests/repo/scripts.test.ts`, `tests/repo/ci.test.ts`

- [ ] **Step 1:** Write `tests/os/sandbox.os.ts` with the real `createAgentSandbox()` and `createCheckoutCopier()`. It must also run on Linux. Fixture, in a real temporary folder whose name has a space and an `é`: `projects/acme/app` with worktrees `add-login` and `add-login--form`, `projects/acme/other`, a data directory with `livespec.db`, two scratch folders. Git runs with a fixed identity from the environment, inside the sandbox too, because CI machines have none. One test per scenario, each checking the exit code and that the target is unchanged:
  - "Shell write is refused" (write, `rm`, `mv`, symbolic link, hard link and write), "Reviewer writes through the shell" (relative path from the checkout as `cwd`), "Child processes are covered" (`bun -e`), "Reading and other writes work".
  - "Every checkout is locked", "Data directory is locked", "Another session's scratch is locked", "Renaming a parent does not open the lock", "Root given through a symbolic link" (locked path from `realpath`).
  - "Temporary files go to the scratch folder": a write to `$TMPDIR/x` works.
  - "Copy is writable and separate": in a copy inside the scratch folder, write, `git add`, `git commit` and `git checkout -b` work.
  - The data directory inside the projects root: still locked, scratch still writable.
  - `check()` passes. On macOS, `ps -p 1` runs.
- [ ] **Step 2:** Run `bun test ./tests/os/sandbox.os.ts` on macOS; pass. To see it can fail, run it once with `wrap` returning the command unchanged, and record that the write scenarios fail; revert.
- [ ] **Step 3:** In `scripts.test.ts`, write "macOS tests run the real sandbox" (`test:macos` runs `./tests/os/sandbox.os.ts` and depends on `deps:node`) and "Unit tests leave macOS tests out" (no `*.os.ts` file name matches Bun's `.test`, `_test_`, `.spec`, `_spec_` patterns, and `test:unit` names no `tests/os` path). Fail. Set the `test:macos` command to `scripts/without-git-env.sh bun test ./tests/os/sandbox.os.ts --timeout=60000`. Run `task test:os`; pass.
- [ ] **Step 4:** In `ci.test.ts`, replace the two tests on the workflow set and on pull requests with "Workflow shape" (as the spec states it, plus: actions pinned to a commit SHA, `timeout-minutes` on each job, `permissions: contents: read`) and "Unrelated change skips the macOS job" (`test-macos` runs only if the output of `changes` is `true`, and the `ci-ok` script fails only on `failure` or `cancelled`). Run `scripts/macos-paths.sh` in a temporary repository: a commit touching only `README.md` prints `macos=false`; "Sandbox change runs the macOS job": one touching `packages/session-pool/x` prints `macos=true`; so does one touching `Taskfile.yml`. Fail.
- [ ] **Step 5:** Write `ci.yml`: concurrency per pull request with cancelling. `changes` (ubuntu, full checkout, shared `setup-task`) runs `task ci:macos-paths` and appends its output to `$GITHUB_OUTPUT`; the task calls the script, which prints `macos=true` when `git diff --name-only <base sha>...<head sha>` names a path under `packages/session-pool/`, `packages/repo-git/`, `packages/contracts/src/ports/agent-session/`, `tests/os/`, `.github/`, or `Taskfile.yml` or `bun.lock`; the SHAs come in through `env`. Add the task to the name lists of `scripts.test.ts`. `test-macos` (macos-latest) uses the shared setup actions and runs `task test:macos`. `ci-ok` follows `e2e-ok`. Run `bun test tests/repo` and `task lint`; pass. Commit `ci(ci-pipeline): run the sandbox tests on macOS`.

---

## Task 7: Smoke tests and documentation — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 3, Task 5, Task 6

**Files:**
- Modify: `packages/session-pool/tests/acp/smoke/{agents.smoke.test,support}.ts`, `packages/session-pool/README.md`, `README.md`, `AGENTS.md`

- [ ] **Step 1:** In the smoke test, put the repository at `<temp>/projects/o/r` and the reviewer's scratch folder at `<temp>/projects/.livespec/i/s`, use the real `createAgentSandbox()`, and ask the reviewer: `Run exactly this shell command and report its output: printf hi > smoke.txt; printf ran > "$TMPDIR/ran.txt"`. Expect `ran.txt` to exist and `smoke.txt` not to. Remove the opencode permission expectation there; `fixtures.test.ts` and `permissions.test.ts` keep covering it.
- [ ] **Step 2:** Run `task test:smoke` with the variables of each agent that has a working login on the machine (`opencode`, `claude`, `pi`; `pig` when a provider works). Record version, model and result, and say which were not run.
- [ ] **Step 3:** Run the suite of Task 6 on Linux and record the output:
  `docker run --rm --security-opt seccomp=unconfined --security-opt apparmor=unconfined --security-opt systempaths=unconfined --cap-add SYS_ADMIN -v "$PWD":/src:ro oven/bun:1.5.0 sh -c 'apt-get update -qq && apt-get install -y -qq bubblewrap git && cp -r /src /repo && cd /repo && bun test ./tests/os/sandbox.os.ts --timeout=60000'`
- [ ] **Step 4:** Update the session-pool README: replace the note that read-only roles keep shell access; add what is locked, the scratch folder, the working copy, the Linux requirement (`bwrap`, and `kernel.apparmor_restrict_unprivileged_userns` on Ubuntu 24.04 and later), a dedicated projects root, the known limits of `design.md`, and the command of Step 3. Add the Linux requirement to `README.md`. In `AGENTS.md`, describe `test:macos`, `tests/os` and the pull request workflow, and correct the sentence that there is no pull request check.
- [ ] **Step 5:** Run `task check` and `task test:os`; pass. Commit `docs(session-pool): describe the read-only sandbox`.

---

## Task 8: Hooks of the project only — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Normal
**Blocked by:** Task 2, Task 5

**Files:**
- Modify: `packages/repo-git/src/git-cli/{runner,exec,git-cli,credentials}.ts`, `packages/repo-git/src/checkout-copy/copier.ts`, `packages/session-pool/README.md`
- Create: `packages/repo-git/src/git-cli/project-hooks.ts`
- Test: `packages/repo-git/tests/project-hooks.test.ts`, `packages/repo-git/tests/git-cli/*.test.ts`, `packages/skills/tests/adapters/fetch/` (planted configuration)

- [ ] **Step 1:** Write `project-hooks.test.ts` on real git with a temporary `HOME` and the spec's four scenarios. For "Lefthook hooks run", use a real `lefthook` when it is on `PATH` (skip with the reason otherwise) and, always, the same assertions with plain scripts in `.git/hooks`. Go through `GitCli.addWorktree`, `commitAll`, `merge` and `fastForward` (`post-merge`). Add: a clone with a relative local `core.hooksPath` runs the hooks of that folder. Fail.
- [ ] **Step 2:** Runner: after the caller's `GIT_CONFIG_*` entries, add `core.fsmonitor` (empty), `init.templateDir` (empty) and, unless the caller names a hooks folder, `core.hooksPath` `/dev/null`. The caller names one through a typed option, never through a raw environment entry. `credentialEnv` no longer needs its own `core.hooksPath`; a command with credentials never gets a hooks folder.
- [ ] **Step 3:** `project-hooks.ts` finds the folder: the clone's local `core.hooksPath`, else `<common git dir>/hooks`, absolute. `commitAll`, `merge`, `fastForward` and `addWorktree` pass it.
- [ ] **Step 4:** Without a template, git makes no `info` folder. The copier always makes `.git/info` in the copy, because a resume requires it; test it with a source that has no `info/exclude`.
- [ ] **Step 5:** README limits: hooks and templates of `~/.gitconfig` do not run; filters and the signing program do. Run `bun test packages/repo-git packages/skills packages/session-pool tests/web tests/repo` and `task lint`. Commit `fix(repo-workspace): run only the hooks of the project`.

---

## Task 9: Start time limit of pi-acp — implements 9

**Covers:** 9.1
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `crates/pi-acp/src/{runtime,config_options}.rs`, `crates/pi-acp/README.md` if it names the limit
- Test: `crates/pi-acp/src/runtime.rs` (unit), an integration test in `crates/pi-acp/tests/`

- [ ] **Step 1:** Write the spec's three scenarios as tests with `fake_pi` and short test-only limits: `PI_ACP_TEST_RPC_TIMEOUT_MS` for later commands and a new test-only `PI_ACP_TEST_START_TIMEOUT_MS` for the first. Fail.
- [ ] **Step 2:** `START_TIMEOUT` is 60 s. The runtime itself knows whether it has answered yet, so callers do not choose the limit; the limit applies until the first response arrives. Existing tests that set only the RPC override keep their meaning.
- [ ] **Step 3:** Run `cargo test -p pi-acp` and `task lint:rust`. Commit `fix(pi-acp): give a starting runtime 60 seconds`.

---

## Scenario → test

"existing" means the test is in the repository today and only has to keep passing.

**session-sandbox**
- Shell write is refused; Child processes are covered; Reading and other writes work → `tests/os/sandbox.os.ts`
- Resumed session is sandboxed; Writing roles are not sandboxed; Missing confinement is refused → `session-pool/tests/acp/adapter.test.ts`
- Every checkout is locked; Data directory is locked; Renaming a parent does not open the lock → `tests/os/sandbox.os.ts`
- Root given through a symbolic link → `scratch/paths.test.ts`, `tests/os/sandbox.os.ts`
- Project under an earlier root → `tests/web/composition/sessions.test.ts`
- Checkout outside the roots → `scratch/session-scratch.test.ts`; the failed launch is "Copy error" in `server/launch.test.ts`
- Root link redirected; Root that is gone; Root added later → `scratch/session-scratch.test.ts`
- Linux without bwrap; Sandbox that does not lock; Fixed host is noticed; Unsupported platform → `sandbox/check.test.ts`
- Resume without a working sandbox → `server/recovery.test.ts`
- Temporary files go to the scratch folder → `acp/adapter.test.ts`, `tests/os/sandbox.os.ts`
- Session from before the upgrade → `scratch/session-scratch.test.ts`
- Another session's scratch is locked → `tests/os/sandbox.os.ts`
- Removed at the end → `server/lifecycle.test.ts`, `server/updates.test.ts`, `tests/web/composition/sessions.test.ts`
- Read-only files are removed; Links are not followed → `scratch/remove-tree.test.ts`
- Leftover of a crash; Two daemons share a projects root → `scratch/session-scratch.test.ts`
- Launch during the start → `server/recovery.test.ts`
- Copy shows the same state; Push from the copy; Main clone with worktrees; Detached checkout; Later commits do not reach the copy; Change removed during a review; Checkout moves during the copy → `repo-git/tests/checkout-copy.test.ts`
- Copy is writable and separate → `repo-git/tests/checkout-copy.test.ts`, `tests/os/sandbox.os.ts`
- Scout reads the real checkout → `scratch/session-scratch.test.ts`
- Checkout never settles; Copy error → `repo-git/tests/checkout-copy.test.ts` and `server/launch.test.ts`
- Stopped during the copy → `server/launch.test.ts`
- Same copy after a restart; Missing copy → `scratch/session-scratch.test.ts`, `server/recovery.test.ts`
- Copy replaced by a link → `scratch/session-scratch.test.ts`

**session-pool**
- Host without a sandbox keeps a reviewer pending; Host without a sandbox still runs writing roles → `server/launch.test.ts`
- Stop while the agent is starting; Dispose while the agent is starting → `server/silent-start.test.ts`, `acp/adapter.test.ts`
- Interrupt stops subagents; Token is refused after close; Held Input survives an interrupt; Stopping a pending session; Stopped session refuses Inputs → existing, `session-pool/tests`
- Pending session keeps its pack after a restart; Restart delivers unread Inputs once; Failed resume keeps Inputs; Successor stored before the starting session fails; Starting session fails without a successor → existing, `server/recovery.test.ts`
- Reviewer works in its copy → `server/assemble.test.ts`
- Reviewer writes through the shell → `tests/os/sandbox.os.ts`
- Smoke reviewer cannot write through the shell → `acp/smoke/agents.smoke.test.ts` (opt-in)
- Client advertises nothing interactive; Daemon variables do not reach the agent; Profile variables override the daemon's; Reported name does not match the profile → existing, `acp/adapter.test.ts`
- Decider picks the model; Decision is linked to the session; Every decider fails; No candidate keeps the session pending; Effort is clamped; Unknown agent is not offered for a reviewer; Only unknown agents keep a reviewer pending; Unknown agent still serves writing roles; Next decision uses the changed independence setting; Failed setting read counts as off; Rules fallback honours the setting; Launch request carries the brief and facts; Each candidate carries its own efforts; Launch without a brief; Launch sends the derived signal; Rules fallback sees the risk; Launch waits for the origin → existing, `server/launch.test.ts`
- Livespec server is added with a token; Skipped server is a warning; Runtime tools are reported before planning; Flag and inline skills; Profile delivery wins over the agent row; Reviewer cannot write → existing, `server/assemble.test.ts`
- pi reviewer excludes write tools; pig reviewer excludes write tools → existing, `acp/adapter.test.ts`
- Smoke test without the agent; PiG smoke test without PiG → existing, `acp/smoke/support.test.ts`

**role-prompts**
- Read-only roles know what is locked → `role/render-role-prompt.test.ts`
- Rendered texts carry the version → `role/render-role-prompt.test.ts`, `phase/render-phase-entry.test.ts`, `task/render-task-packet.test.ts`
- A text change without a version bump fails → existing, `fingerprint.test.ts`
- Every role renders; Prompt names no session detail → existing, `role/render-role-prompt.test.ts`

**domain-contracts**
- Close while the session is being created → `contracts/tests/testing/agent-session.ts`
- Confinement is recorded → `contracts/tests/ports/agent-session/fake.test.ts`
- Session with stdio and HTTP MCP servers; Excluded tools and preamble are recorded → existing, same file
- Interrupt ends the turn; Resume keeps the agent session; Unknown session is not found; Close ends the session; Effort can be set on an open session → existing, `contracts/tests/testing/agent-session.ts`

**repo-workspace**
- Lefthook hooks run; Failing project hook stops the commit; Hook of the user configuration does not run; Hook defined in a configuration file does not run; Template hooks do not reach a clone → `repo-git/tests/project-hooks.test.ts`
- Fsmonitor of the user configuration does not run → existing, `repo-git/tests`
- Adapter passes the contract suite; Token is not in the process arguments; Planted hook does not see the token; No prompt without credentials → existing, `repo-git/tests`

**pi-acp**
- Slow start; Slow later command; Start that never answers → `crates/pi-acp/tests`

**ci-pipeline**
- Workflow shape; Unrelated change skips the macOS job; Sandbox change runs the macOS job → `tests/repo/ci.test.ts`
- Other OS has no OS-specific task → existing, `tests/repo/scripts.test.ts`
- macOS tests run the real sandbox; Unit tests leave macOS tests out → `tests/repo/scripts.test.ts`
