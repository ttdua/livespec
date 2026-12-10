# Verification Report

**Change**: `repo-workspace-remote-ready`
**Verified at**: `2026-12-10 16:10`
**Iteration**: `1` (verified at `3e04ece`; see the addendum for the later CI fix `a6c6a18`)
**Verifier**: parent session plus `superspec.verifier` (read-only evidence for checks 3 to 5)

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
Change 'repo-workspace-remote-ready' is valid
(3 warnings: requirement text longer than 500 characters; accepted, one behaviour each)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

12 of 12 checkboxes ticked (`openspec instructions apply`: complete 12, remaining 0). Note: `apply.md` says "14 of 14"; the real count is 12 (see Suggestion 1).

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | n/a | no |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (none)
- [x] RENAMED: not applicable (none)

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| repo-workspace: Repo workspace package | MODIFIED | Pass | `packages/repo-git/src/workspace/repo-workspace.ts:24-37`, `:41`; `workspace/boundary.test.ts:7` |
| repo-workspace: Clone progress events | ADDED | Pass | `workspace/project-clones.ts:81-110`, `workspace/clone-events.ts:13,32-127` |
| repo-workspace: Clone cancellation | ADDED | Pass | `project-clones.ts:87-101`, `git-cli/git-cli.ts:82-85`, `git-cli/clone-cleanup.ts:37-46`, `git-cli/runner.ts:93-98` |
| repo-workspace: Git CLI clone progress and cancel | ADDED | Pass | `git-cli/git-cli.ts:51-79`, `git-cli/clone-progress.ts:4-45`, `git-cli/clone-reporter.ts:25-30`, `git-cli/runner.ts:79-91`, `git-cli/exec.ts:71-83` |
| domain-contracts: Domain event catalog | MODIFIED | Pass | `packages/contracts/src/events/catalog.ts:116-124,139-175` |
| domain-contracts: GitPort repositories and worktrees | MODIFIED | Pass | `packages/contracts/src/ports/git/port.ts:46-65`, `ports/git/fake.ts:110-139` |
| domain-contracts: Fake control hooks | MODIFIED | Pass | `ports/git/fake.ts:81,86` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` (typecheck, lint, format:check, test, build), run in the worktree
**Result**: exit 0, 3376 pass, 0 fail. Verifier also ran `bun test packages/contracts packages/repo-git`: 685 pass, 0 fail.

All 20 repo-workspace and all domain-contracts scenarios map to tests (names and lines in the verifier report; main files: `workspace/repo-workspace.test.ts`, `workspace/clone-events.test.ts`, `git-cli/clone-progress.test.ts`, `git-cli/runner.test.ts`, `test/git-cli.clone.test.ts`, `test/git-cli.events.test.ts`, `contracts/src/testing/git.ts`, `ports/git/fake.test.ts`, `events/catalog.test.ts`). Weaker ones are listed under Warnings. Typecheck-dependent scenarios (payloads, exhaustive switch) are covered by the passing `bun run typecheck` inside `bun run check`.

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code, except the drift below
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code, except the drift below

**Drift warnings** (non-blocking):

- `design.md:21` maps `Enumerating` to `counting`; spec, plan and code ignore `Enumerating` (no percent).
- `createProgressParser` has an extra `end()` (`git-cli/clone-progress.ts:16,41`) that `apply.md` "Contract deviations" does not list (internal contract).
- All other Contracts entries match: `CloneProgress`, `CloneOptions`, `GitPort.clone`, both event payloads, `CommandRunner`/`ExecOptions`, `RepoWorkspaceDeps`, `openProject` options, `createProgressThrottle`.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

`git status --porcelain` empty before and after the test run.
**Commit range**: `538208e..3e04ece` (later extended to `538208e..a6c6a18`, see addendum)

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting: no CRITICAL issue; fresh gate green; documentation drift and a few weaker tests (below)
- [ ] FAIL

**Next step**: run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`.

### Issues

**CRITICAL**: none.

**WARNING**
1. `design.md:21` listed `Enumerating` as `counting`. Fixed after verify: the line now says `Enumerating` is ignored.
2. `createProgressParser.end()` was undeclared in `apply.md` "Contract deviations". Fixed after verify: it is listed there.
3. "Real clone reports ordered progress" runs over `file://` (`test/git-cli.clone.test.ts:229`), not the authenticated test server the spec scenario names; the authenticated case (`test/git-cli.events.test.ts:34`) checks only the final events. Recommendation: either reword the scenario to "a local remote" or extend the authenticated test with per-phase ordering.
4. `packages/repo-git/src/git-cli/runner.test.ts:69-80` does not prove the SIGKILL really ends the process (the abandon timer also ends the call). Recommendation: assert the process is gone (pgrep on a marker, as in `git-cli.clone.test.ts:245`).

**SUGGESTION**
1. `apply.md` said "14 of 14" tasks; the file has 12 checkboxes. Fixed after verify.
2. `repo-workspace.test.ts:792` ("failing bus") asserts only `clone.path`; also assert `reused` and `head`.
3. The service-level "Success without a final git line" case runs against the fake, which always forces 100; the adapter-level test covers the real path.

---

## Addendum: CI fix after verify (`a6c6a18`)

After finalize, CI on PR #134 failed on one test. Root cause and fix are in `apply.md` ("Post-finalize CI fix"): the runner now stops git's helper processes through the process group (also resolving the SIGKILL/orphan limitation), and the hanging-clone test now really hangs and asserts it. Warning 4 (SIGKILL escalation not proven) is partly addressed by the new process-group test. Fresh run at `a6c6a18`: `bun run check` exit 0, 3377 pass, 0 fail; CI green. Outcome stays `PASS_WITH_WARNINGS`; warning 3 (progress ordering over the authenticated test server) is closed: `test/git-cli.events.test.ts` now asserts known phases, integer percents and no decrease inside a phase on every progress event of the authenticated clone. Remaining warning: the SIGKILL escalation assertion (warning 4), tracked in issue #135.
