# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `forge-gitea`
**Iteration**: `1`
**Applied at**: `2026-12-09 09:10`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, parallel lanes in child worktrees)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.forge-gitea`
- **Worktree branch**: `forge-gitea`
- **Feature branch**: `change/forge-gitea`
- **Base branch**: `main`

---

## Commits

- **Range**: `416eebb..0b5adee` (plus this receipt commit)
- **Count**: `24` (including 6 lane merges and 5 tasks.md tick commits)

---

## Tasks

- **Completed**: `20 of 20` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `rest/retry.ts` (internal, new): the Task 2 review found the retry policy (`decide`, the exchange loop, JSON answer parsing, list extraction, failure messages) copied verbatim from `github/http.ts`. It now lives in `rest/retry.ts` (`createExchange`, `decide` and their types) and both transports use it; each keeps its own headers, URL building and pagination. GitHub messages and logs are unchanged and its fixture replays green. Plan Contracts updated.
- `GtStatus` (internal): the state field is `status`, matching Gitea's commit-status JSON. Plan Contracts updated.
- `test/support/cassette.ts` (test-only): exports `CassetteMeta`, `RecordingOptions` and a defaulted generic `Cassette<M>`, so GitHub usage is unchanged; GitHub hygiene is `githubHygiene(repo)`. Plan Contracts updated.
- `getChecks` behaviour (no contract shape change): Gitea 1.27.3 answers `"statuses": null` for a commit without statuses (seen while recording, confirmed with curl). It now counts as an empty list, as the spec scenario "Head without statuses" requires (`e318cd0`, with a unit test).
- `tests/web/composition/github-forge.test.ts`: the `tsc` error that came from `main` (`AppAdapters` missing `verify`, `linker`, `knownSecrets`) is fixed with the existing `verifyFakes()` helper (`4e3c46c`), so the gate is green.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `sequential` | `416eebb..49f7135` | clean (3 minor) | n/a |
| 2 | `forge-gitea--task-2` | `ed53fb0..99770ec` | clean after fix round 1 (retry policy shared) | `0e9b47d` |
| 3 | `forge-gitea--task-3` | `ed53fb0..81155f4` | clean | `04f5c2b` |
| 4 | `forge-gitea--task-4` | `beb6316..9b88037` | clean (4 minor) | `1b7cbbe` |
| 5 | `forge-gitea--task-5` | `beb6316..038998d` | clean (4 minor) | `c557293` |
| 6 | `forge-gitea--task-6` | `d3c5796..7761912` | clean after fix rounds 1 (null statuses) and 2 (script cleanup) | `4ec051f` |
| 7 | `forge-gitea--task-7` | `d3c5796..c9dc3b3` | clean | `cf03c1a` |
| 8 | `sequential` | `e9e4a66..c933833` | covered by final review | n/a |

Final whole-branch review (`416eebb..0b5adee`): ready to merge, 0 Critical, 0 Important. 5 minors, none required before merge: the catch-all `unavailable` message, `addLabels([])` still requests, a throwaway password on `docker exec` argv, unencoded fixed sandbox path segments, and no test pinning the 30 s default timeout. Every deferred task minor was triaged as not blocking.

Fixture: `packages/forge/test/fixtures/gitea/contract.json` was recorded with `scripts/record-gitea.ts` against a throwaway `gitea/gitea:1.27.3` container on Kiri (92 exchanges, 17/17 contract tests, merge-title check passed, container removed). Replay passes offline. It contains no token, no `authorization` key and no e-mail other than `redacted@example.invalid`.

Gate: `bun run check` exit 0 at `c933833` (2889 tests pass, typecheck, lint, format and build clean).

---

## Next step

Run `/opsx-verify`.
