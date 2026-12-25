# Retrospective: ship-and-merge

## Wins

- Checking against a real Gitea found what no suite could show: the in-memory forge kept the head of a merged pull request, Gitea does not. The contract suite now moves and deletes the branch after a merge, recorded on both forges.
- The merge check rests on git alone: the merge is repeated and the trees are compared. It was tried on hundreds of generated merges before it was built.
- Reviews of the fixes found further paths to the same defect (an approval used for commits the user never saw), so it was closed as a class.

## Misses

- The plan itself asked for the first critical defect: a later attempt should store whatever branch head it finds. A test pinned it.
- The fakes answered more kindly than the forges (merged head, one 404 for everything), and several tests passed only because of that.
- Two warnings of the last verification are left to #397: a folder that stays after a half-failed removal, and a second Ship gate in projects whose hook rewrites commit messages.

## Plan deviations

- Four fix iterations after the first apply, Tasks 10 to 13.
- Contract additions decided by the owner during apply: `PullRequest.fromFork`, `GitPort.changedPaths`, `Shipment.approvalWaiting`, `GitStatus.hasSubmodules`, the error details of an unreadable merged head, `GitPort.containsWork`, `RepoWorkspace.fetchMain`, and git 2.38 as the minimum. They are in `apply.md`.
- New deltas for `repo-workspace`, `units-and-evidence` and `ui-connections-projects`.

## Skill/workflow compliance

- No hook was bypassed and nothing was pushed before the code review gate, which the user approved.
- Three small groups of fix commits and the last rebase were read by the parent only; `apply.md` names them.
- The parent several times started a check in parallel with the agent it depended on, and had to repeat it.

## Surprises

- A GitHub recording holds tokens in `download_url` for a private repository. The recorder now redacts them and a scan refuses them; `main` had such lines before.
- `main` moved eight times during the change. Every rebase renamed or merged something: event types, migrations, wiring, recordings.
- Browser and Rust tests timed out on a machine with a load average of 100 to 200 (#314, #272).

## Promote candidates

- A fake of an outside system is checked against the real one for every state the code decides on, not only for the calls it makes.
- An approval stores what it approved at the moment it is given.
