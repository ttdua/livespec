## Design Summary

A change that passed review goes from its Ship gate to a merged change without leaving the app, and an abandoned change leaves nothing behind that blocks other work. Scope, decisions and acceptance criteria come from issue #46; this document settles only what the issue and the code left unsaid.

**Ship.** When the user approves the Ship gate, the application exports `specs/`, pushes the change branch and opens the pull request with the standard description, `Refs` for each linked issue and the marker line. When the gate is approved again after a return to an earlier phase, the same pull request is updated.

**Watch.** The application reads the state of the pull request and its checks from the forge, stores it per change and publishes `pull-request.checks-changed` when it changes. The board and the Ship gate read the stored state in one query and never call the forge per row.

**Required checks.** Each check keeps its name and state, and is marked required when the forge says so.

| What the forge reports | What decides the merge |
|---|---|
| Some checks are required | Every required check must have passed; other checks never block |
| A required check has not reported yet | It is listed as pending, so the merge is refused |
| No check is required, or the forge does not show which are | Every reported check must have passed |
| No check at all | Merge is allowed, with a warning |

**Merge.** Only the user merges, with a separate confirmation, always squash. Before asking the forge, the application verifies everything that could refuse the merge later: the approved Ship gate, merged dependencies, valid and conflict-free durable docs, a clean worktree, and a pull request head equal to the change branch head.

**After the merge**, in this order:

1. The main clone is fast-forwarded. If that fails, the change waits and the project shows a system problem.
2. The change is recorded merged and its spec delta becomes the new durable doc versions, together. Dependent changes become `ready` only now, so their worktrees start from the merged code.
3. Linked issues whose changes are all merged are closed with one comment; the local and remote branch and the worktrees are removed.

A stop of the application at any point is recovered at the next start, without a second merge, comment or pull request.

**Abandon.** The pull request is closed if there is one, the change's label is removed from its issues with a one-line comment, and the draft spec delta is discarded so its spec locks are released.

## Alternatives Considered

### Alternative A: A separate shipping module with its own record per change
- **Approach**: one module owns the pull request record and the steps after each user decision; forge and git work is stored with the decision and retried until done.
- **Pros**: survives a crash between any two steps; one place for the board and the Ship gate to read; the change lifecycle stays free of forge and git.
- **Cons**: one more module and one more stored record.
- **Why chosen**: see Agreed Approach.

### Alternative B: Extend the change lifecycle module
- **Approach**: store the pull request on the change itself and run the steps from its commands.
- **Pros**: no new module; one aggregate to load.
- **Cons**: every check update becomes a new version of the change and competes with its phase commands; forge and git concerns enter a module specified to have neither.
- **Why not chosen**: it breaks the boundary `change-lifecycle` specifies, for no gain to the user.

### Alternative C: React to events only
- **Approach**: listen for the answered gate and the merged or abandoned change and act on it, storing nothing about progress.
- **Pros**: least code.
- **Cons**: an event missed while the application stops leaves an approved change without a pull request, or a merged one with open issues; nothing repairs it.
- **Why not chosen**: `30-platform.md` §7 (R4, R7) forbids required work that rests on the event bus alone.

### How required checks are known
- **Marked by the forge (chosen)**: true to the acceptance criterion; an optional failing check does not block. Costs one more forge read per check summary.
- **Treat every check as required**: no extra read, but an optional failing check blocks the merge for ever and a required check that has not reported goes unnoticed.

## Agreed Approach

Alternative A, with required checks marked by the forge. A merge cannot be undone and spans the forge, git and the store, so progress must be recorded and every step must be repeatable; that needs an owner, and the change lifecycle is specified not to be it.

The user chose to keep the shape of a check and add only a required mark, provided the APIs show it. Checked on 2026-12-23:

- **GitHub**: the branch read returned the required check names for `cli/cli`, `microsoft/vscode` and `kubernetes/kubernetes` with an account that cannot write to them. Rules set through rulesets come from a second read; it answered, but none of the repositories tried had such a rule.
- **Gitea**: the branch read returned the required check names on a live server (version 28.4.0), for example `ci / ci-ok (pull_request)`, and an empty list for unprotected branches. It was read with an admin token; the v1.27.2 source shows no admin condition on these fields. The source also matches them as glob patterns, not as plain names.

## Key Decisions

Stated to the user with the design; no objection was raised:

- **Merged directly on the forge**: recorded like a merge in the app. When the change does not meet the conditions to be recorded merged, it stays open and shows a system problem.
- **Issues**: only a merge closes an issue. An abandoned change no longer counts as linked; an issue with another open change stays open.
- **Issues created by a Shaping** are not stored with a number today, so they are found by the label `livespec:<change>`, in addition to the merged read of a change's issues from #215.
- **Abandon keeps the branch and worktrees**, so unmerged code is not lost.
- **"No CI"** is concluded only when no check has appeared 2 minutes after the push.
- **A failing check** is shown, not sent to the main agent. A separate issue is proposed for that.
- **The Ship gate can list the issues a merge will close**, as #215 asked. This change provides the read; `ui-review-ship` (#55) shows it.

Added while writing this document, not yet seen by the user:

- **Abandon discards the draft spec delta.** Nothing in production does so today, so an abandoned change would hold its spec locks for ever and block other changes from editing those items.
- **The pack's `durable-docs` check of the ship phase** is run by this change, as the core check catalog assigns it: the docs with the delta applied must be valid and free of conflicts.

Existing requirements this change touches:

| Requirement | Effect |
|---|---|
| `domain-contracts` › ForgePort pull requests | altered: checks carry the required mark; a merged pull request reads with its merge commit; a remote branch can be deleted |
| `domain-contracts` › Domain event catalog | altered: `pull-request.checks-changed` can also say there are no checks |
| `forge-github` › GitHub check summary, GitHub pull requests | altered the same way |
| `forge-gitea` › Gitea check summary and pull requests | altered the same way |
| `change-lifecycle` › Merge recorded, Abandon | altered: the merge is recorded together with the new doc versions; an abandon starts the clean-up above |
| `durable-docs` › Apply on merge, Lock lifetime | rules kept; the apply can take part in the merge record |
| `specs-export` › Export before push; `repo-workspace` › Main clone fast-forward, Worktree cleanup | used as specified |

Out of scope: the Ship gate dialog and Merge button (#55), closing sessions and withdrawing requests of a closed change (#238), changes without a spec delta as a kind (#47), pull request reviews by other people.

## Open Questions

None that block the design. One dependency on the user: the new forge calls need their recorded exchanges made again against a GitHub and a Gitea sandbox repository.
