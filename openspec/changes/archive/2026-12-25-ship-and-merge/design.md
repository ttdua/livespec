## Context

- `ChangesService.recordMerge` and `abandon` exist but have no production caller for the merge path, and neither touches the change's delta. `DurableDocs.discard` has no production caller.
- `SpecsExport.exportAndPush`, `RepoWorkspace.fastForwardMain` and `removeChange`, and the forge adapters are built and unused by any flow.
- New worktrees are cut from the main clone's local integration branch (`main-session-request.ts`), so the main clone must be updated before a dependent change becomes `ready`.
- The store has one SQLite connection. Outside calls never run inside a transaction (`30-platform.md` §7), and a package that cannot name another package's tables gets a port that opens the transaction (R3).
- `getChecks` returns every check without saying which are required. A pull request read does not carry its merge commit. No port deletes a remote branch.

## Goals / Non-Goals

**Goals:** the flow in `brainstorm.md`, safe to stop at any point; the change lifecycle stays free of forge and git; one query for the pull request state of a project.

**Non-Goals:** screens and remote functions (#55); durable session and request closing (#238); webhooks; a system problem notification (the problem is a status reason on the board); reading back the number of an issue a Shaping created.

## Decisions

**D1. A `Shipment` per change in a new package `@livespec/shipping`.** It depends only on `contracts`, `store`, `kysely` and `valibot`; everything else is a port. Stages, each carrying only its own data:

| Stage | Leaves to | When |
|---|---|---|
| `publishing` | `open` | pull request stored |
| | `landing` | its older pull request was merged on the forge |
| `open` | `publishing` | new approval |
| | `merging` | merge command allowed |
| | `landing` | merged on the forge |
| `merging` | `landing`, `open` | merged; refused, still open or closed |
| | `publishing` | not merged, and a newer approval was stored meanwhile |
| `landing` | `merged` | main clone updated and change recorded |
| | `unrecorded` | the merge does not fit the change, or the record is refused |
| `unrecorded` | `landing`'s steps again | in `ship`, gate approved, same head |
| | `publishing` | new approval with new commits, or a stored one that the landing overtook |
| any but `merging`, `landing`, `merged` | `abandoned` | change abandoned |

Alternative: fields on `Change`. Rejected in `brainstorm.md`.

**D2. Publish, merge and landing follow R5; the stored stage is the repair path.** Each needs a result from outside (pull request number, merge commit), so the service calls first and records the result. A watcher calls `sync()` at start and every 30 s. It picks up approved gates that no shipment was published for, and every shipment in `publishing`, `merging`, `landing` or `unrecorded`. An outbox effect was considered; it gives up after three attempts within seconds, while a dirty main clone may need the user for hours.

**D3. Work after a close is an outbox effect (R4).** Three kinds, enqueued in the transaction that closes the change: `shipping.close-issues`, `shipping.clean-up` and `shipping.release` (abandon). Comments carry a marker line, as the Shaping comments do, so a repeat does not comment twice.

**D4. A gate approval is identified by its request id.** The latest approved Ship gate of the current phase iteration is published once per request id. New commits after an approval need a new Ship gate, which the main agent can already open in the same iteration, so nothing is pushed that the user did not approve. The first attempt stores the branch head before it calls the forge; a retry walks the first-parent chain and accepts only commits with the message `docs(specs): export <change>` that change nothing outside `specs/` after it. The message alone could be copied, and a file written while the export runs can land in its commit. When the first attempt cannot read the head, the approved head stays unknown for that approval and only a new gate helps: any head read later may hold work the user never saw. A commit made between the approval and the first attempt is not detected: the attempt follows the approval at once, and only a stop of the application widens that gap. An approval that meets a running merge or landing is stored with the head of that moment, because a landing can wait for hours; the head is read before the attempt enters the queue of the change (D12). That read is made once per approval, kept in memory until the approval is stored, and shared by the approval event and the synchronisation; a failed read is kept too, so a later one cannot replace it. While the shipment is `merging`, `approvalWaiting` marks such an approval, so that a merge that ends unmerged goes on with it; a problem code would show a normal state as blocked.

**D5. `merging` is stored before the forge is asked.** When the answer is lost, the service only reads the pull request: merged → `landing`; open → back to `open`. It never sends a second merge request on its own. The unit that stores `merging` also refuses while another shipment of the project is on its way to be recorded, because the docs check cannot see that delta yet. A return bumps the shipment's version through D6, so a merge decided before it loses the optimistic write; the command then reads the change again and either decides anew (the watcher stored a check) or answers `change-moved`.

**D6. Closing a change goes through one port, `ChangeClosing`.** `ChangesServiceDeps.units` (`ChangeUnits.transact`) opens the transaction and hands each command the `StuckRaiser` and `ChangeClosing` bound to it. `StuckRequests` keeps only `answer`. The adapter applies or discards the delta, moves the shipment and enqueues the effects. It hears a return too, to refuse it during a merge and otherwise to bump the shipment. Alternatives: a cast from the changes transaction to the app tables (forbidden in production code), or a third argument on `StuckRequests.transact` (a port about something else).

**D7. The durable docs check runs in every `ship` phase**, whether or not the pack names `durable-docs`: the merge applies the delta whatever the pack, so skipping the check would only move the refusal to after the forge merged.

**D8. Merges made on the forge** are detected by the watcher and land the same way. They are recorded only when the pull request head equals the change branch head. Otherwise unpushed commits would count as merged. `merge-in-progress` holds for `merging` and `landing` only. Whatever cannot be recorded becomes `unrecorded`, a stage of its own and not a flag derived from the last problem, because a later failure of another step would overwrite that and close the exit again. From there the change can be returned, abandoned or approved anew, so no merge can trap it. When a new approval has new commits, the shipment forgets the merged pull request first, so a retry cannot land it again.

**D9. Clean-up never loses work.** The local branch and worktrees are removed only when they are clean and the branch head is the merged head, and every unit branch is contained in it (`removeChange` deletes unit branches by force). Otherwise they are kept, and a warning is logged.

**D10. Required checks.** `CheckRun` gains `required?: true`; `CheckSummary.state` keeps its meaning over all listed checks. A required check with no report is listed as `pending`, so the state is never `success` too early. The merge rule is a pure function in `shipping`.

| Forge | Source | Matching |
|---|---|---|
| GitHub | `GET /branches/{base}` (`protection.required_status_checks.contexts`) and `GET /rules/branches/{base}` | exact name |
| Gitea | `GET /branches/{base}` (`status_check_contexts` when `enable_status_check`) | Gitea's glob, where `*` also crosses `/`; an unreadable pattern matches only itself |

A 403, a 404 and a missing `protection` mean "not shown": no check is marked. A 401 fails the call. A 403 that is a rate limit is `rate-limited`, not `unauthorized`, and fails the whole read like every other failure; otherwise an exhausted quota would hide a required check. `Bun.Glob` is not used, because its `*` stops at `/`, which check names contain.

**D11. Polling.** 30 s while the checks answer `checks-pending`, which includes the first 2 minutes without any check, else 5 minutes; a read that failed waits for the next 5-minute turn, while a failed publish or landing is repeated at every synchronisation. The schedule lives in memory. The merge command always reads the forge again.

**D12. Finding a pull request after a lost create.** On `conflict` the service lists the open items and reads the pull requests, those with the same title first, until one has the change branch as its head. This needs no new port method for a rare case. An attempt that finds a stored `publishing` shipment without an open pull request first searches the forge for the change name and takes a pull request of the branch that was merged into the integration branch and whose head is the branch head, because the forge accepts a second one after a squash. A forge whose search index lags can still miss it. The abandon clean-up of a change that was being published reads every open pull request of the branch, since all of them have to be closed, and waits for a publish of that change that is still running: one in-process queue per change, shared by the service and the effect handlers, orders them. Publish, merge and landing use the same queue, so a synchronisation never sees a merge that is still waiting for the forge.

**D12a. A pull request that is gone.** `not-found` for a stored pull request counts as closed only when the same forge still lists the open items of the repository, since a 404 also means lost access. A pull request stored as merged stays merged, and its reads fail, until an approval covers the branch while both the approved head and the branch head differ from the merged head; it is then forgotten as in "Approval after the pull request was merged". If the merge had happened before the deletion, the application cannot know it; the shipment shows a closed pull request, and only another approved Ship gate opens a new one.

**D12b. The head of a merged pull request is the merged head.** Landing, the search for a lost pull request and the clean-up compare it with the branch to tell merged work from later commits. A forge that answers the live head would make later commits look merged, and the clean-up would delete them. The port therefore promises the merged head, each adapter has to provide it, and the contract suite moves and deletes the branch after a merge.

Gitea also moves `refs/pull/<n>/head` when a push arrives while it merges, so the head it names may not be in the merge. The merge commit is the only proof. The check asks git to merge the head into the parent of the merge commit again and compares the trees (`git merge-tree --write-tree`, git 2.38); for a rebase it goes back over the commits that belong to commits of the branch, by the same patch or by the same author, author time and subject, because a changed line nearby gives a rebased commit another patch. The head is corrected where a pull request is read, so that landing, a new approval and the clean-up need no rule of their own. When the merge holds neither the named nor the stored head, the merge commit itself is stored as the merged head: it never equals the branch head, so the merge is not recorded and a new Ship gate goes on; the approval at hand is used up, since publishing it again could repeat merged work. A pull request that was never stored and was then merged that way cannot be told from one that was merged during a push, so the approval at hand opens a second one; the user still confirms its merge. Limits: a merge commit that never reaches the clone, for example because the integration branch was rewritten or the pull request was deleted, keeps the change `unrecorded`, and only abandoning it helps, which the problem message says; a merge that git cannot repeat, for example because of a merge driver or `merge` attribute on the forge or conflicts solved by hand, is not recorded, and a new commit with a new Ship gate is the way out; a rebased commit that matches no commit of the branch by patch or authorship, for example after the branch history was rewritten, can hide a late commit that only undoes earlier work.

**D12c. Submodules.** The repository of a submodule lies in the git directory of the worktree, so removing the worktree deletes its commits, also those that the change branch points to. `git status` cannot tell which were pushed. A worktree with an initialised submodule is therefore kept after a merge, with a warning, and the user removes it. The status itself keeps the project's `ignore` settings: a build that writes into a vendored submodule must not block a publish or a merge. Two consequences are accepted: a unit whose worktree was kept and that is reopened goes on from its old head, so its next round can fail on missing or conflicting code, which the Verify run in the change worktree still catches; and a worktree whose folder the user deleted by hand is removed with its submodule repositories, because deleting the folder was the user's decision. Work that `git status` does not show (files under `--skip-worktree`, a repository of its own in an ignored folder) is removed with a clean worktree, as git itself does.

**D13. Text written to the forge.** Title: `<change name>: <first line of the summary>`, at most 120 characters. Body: the summary, one line per spec item changed, then one `Refs #n` per issue of D14. A closing keyword before an issue reference (`Fixes #12`) becomes `Refs`, because the forge would otherwise close an issue that still has an open change. The squash title is composed again, not read from the forge, where it can be edited; the squash message holds only the `Refs` lines, or `No linked issue.`

**D14. Issues of a change** come from the merged read of #215. For a change created by a Shaping, open issues with the label `livespec:<change>` are added. A change with neither makes no forge call for issues.

**D15. A new event `shipment.changed`.** `pull-request.checks-changed` needs a pull request number, which a failed first publish does not have, and fires only on check changes. Without an event for stages and problems an open board would keep a stale status. The board listens to it.

**Public contracts** (shapes in `plan.md`): `ForgePort`, `CheckRun`, `PullRequest`, the event payload, `ChangesService.mergeIssues`, the `ChangeUnits` and `ChangeClosing` ports, the durable docs in-unit operations, and `@livespec/shipping`.

## Risks / Trade-offs

- [A project without required checks whose CI registers checks one after another could look green early] → the merge reads the forge again and needs the user's confirmation; marking checks as required on the forge removes the gap.
- [GitHub ruleset data was never seen with a real rule] → parsed from the documented shape, tested on a hand-written exchange; an unexpected shape fails the read instead of allowing a merge.
- [Gitea's branch fields were read with an admin account only] → when they are missing, every check must pass.
- [About six requests per poll] → 30 s only while checks run; a `rate-limited` answer is logged and waits for the next turn.
- [`abandon` now reads the `shipment` table] → every test that wires the app must run the `shipping` migrations; the plan lists this.
- [An effect after the close fails for good after three quick attempts] → it is listed by the failed effects service and retried at the next start, as every effect is.
- [A delta repaired after the merge without a new commit leaves the merged `specs/` one export behind] → the next change's export writes it.
- [A second pull request from a branch whose first one was squashed can conflict] → the forge refuses the merge, and the main agent merges the integration branch, as `01-workflow.md` says.
- [A pack whose ship phase has no human gate shows no reason while nobody opens a Ship gate] → the bundled pack has one; accepted.
- [A Shaping's label or issue effect that is retried after its change was abandoned adds the label again (`packages/shapings/src/server/effect-handlers.ts`)] → not fixed here, because it belongs to `shaping`; an issue is proposed.
- [`writeDelta` accepts a write for a closed change and would take a lock again] → no production caller exists yet; proposed as an acceptance criterion of `mcp-tools-change` (#40), which adds the first one.
- [The main session may still be running when the worktree is removed] → a dirty worktree is kept (D9); #238 makes the close durable.

## Migration Plan

One additive migration creates `shipment`. No data is converted: no existing change has a pull request made by the application. After the upgrade, a change in `ship` with an approved gate is published by the first `sync()`. Rolling back the code leaves an unused table.
