## 1. Contracts: events and GitPort clone signature

Blocked by: none

- [x] 1.1 Add `project.clone-progress` and `project.clone-finished` to the domain event catalog (payloads, `EVENT_TYPES`, catalog test samples)
- [x] 1.2 Add `CloneOptions` and the optional fourth argument to `GitPort.clone`; add `clone` progress and cancel cases to `describeGitContract`
- [x] 1.3 Implement progress and cancel in `InMemoryGit` (scripted progress hook, abort before and during the clone)

## 2. Git CLI adapter: progress and cancel

Blocked by: 1

- [ ] 2.1 Add the pure progress parser with tests (carriage returns, split chunks, phases, unknown lines)
- [ ] 2.2 Stream stderr and abort in `CommandRunner` and `GitExec` (signal, `onStderr`, kill escalation, `aborted` result)
- [ ] 2.3 Use them in `GitCli.clone`: `--progress` when `onProgress` is given, cancelled failure, partial directory removal
- [ ] 2.4 Run `describeGitContract` against the adapter and add real-git progress, cancel and token tests

## 3. Workspace service: clone events

Blocked by: 1, 2

- [ ] 3.1 Add the 250 ms progress throttle with tests
- [ ] 3.2 Add optional `bus`, `clock`, `ids` to `RepoWorkspaceDeps` and `events` to `openProject`; publish progress and finish in `ProjectClones` (forced 100 %, outcomes, no events on reuse or refusal)
- [ ] 3.3 Cover cancel, retry after cancel, failing bus and token redaction against `InMemoryGit` and the git CLI adapter

## 4. Docs and gate

Blocked by: 2, 3

- [ ] 4.1 Check the package exports and boundary test, and document progress and cancel in the `repo-git` README
- [ ] 4.2 Run `bun run check`
