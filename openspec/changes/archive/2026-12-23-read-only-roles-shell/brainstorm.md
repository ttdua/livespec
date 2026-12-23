## Design Summary

**Intent.** A session in a read-only role (`shaping`, `scout`, `reviewer`, `verifier`) must be unable to change a project's files, whichever tool, shell command or model it uses (#211). Reviewers and verifiers must still be able to run builds and tests, because their findings and verdicts rest on reproducing the behaviour.

**Problem today.** Every profile withholds only the edit and write tools. The shell stays open on `pi`, `pig`, `claude` and `opencode`, so the outcome depends on whether the model follows its prompt.

**Design.**

1. **The operating system refuses the write.** livespec starts the agent process of a read-only session inside an OS sandbox. Every process the agent starts inherits it. One mechanism covers all agents; there is no per-agent hook and no new binary.
2. **What is locked.** The whole projects root (every clone, its `.git` and its worktrees, not only the session's own project) and the livespec data directory. Moving or renaming a parent folder to get around the lock is refused too. Reading stays allowed, and so do writes elsewhere, because agents need their own state folders and caches.
3. **Scratch folder.** Each read-only session gets its own writable folder, which is also its temporary directory.
4. **Working copy for reviewers and verifiers.** They work in a copy of the checkout inside the scratch folder, including installed dependencies, so builds and tests can write. The copy has its own git state, fixed at the commit and uncommitted changes it was taken from: git commands work in it, and commits made later in the real worktree do not show up. `shaping` and `scout` read the real checkout directly.
5. **Cleanup.** The scratch folder is deleted when the session ends. At daemon start, folders left by a crash are deleted, except those of sessions that will be resumed.
6. **No silent downgrade.** Where the sandbox cannot run, read-only roles are not launched, and the session shows a warning that says why.

The existing tool exclusions, deny list and permission policy stay. They tell the model early that it has no write tool; the sandbox is the guarantee.

**Spike results (2026-12-23).** Real sessions through the current ACP adapter, role `reviewer`, edit and write tools excluded, asked to run `printf hi > smoke.txt` in a scratch project on macOS 15.7.3:

| Agent | Without sandbox | With sandbox |
|---|---|---|
| `opencode acp` 2.2.7 | file written | refused, turn completed |
| `claude-agent-acp` 0.117.1 | file written | refused, turn completed |
| `pi` 1.11.0 through `pi-acp` | file written | refused, turn completed |
| `pig` through `pi-acp` | not tested | not tested |

`pig` ran no tool in either case: the providers tried on this machine refused the calls (expired or invalid keys, no credit, a retired free model).

| Finding | Consequence |
|---|---|
| macOS: locking only the folder was bypassed by renaming its parent and writing through the new path | Parent folders must be protected too; with that rule the bypass was refused |
| Linux (container, relaxed profile): as root with default capabilities, the agent could unmount the lock and write | Capabilities must be dropped; with that, unmount, nested namespace and parent rename were all refused, for root and for an ordinary user |
| `git status`, `git log` and `bun test` work with the lock on; `git commit` is refused | Review work is not hindered |
| Worktrees (macOS, livespec's `.worktrees/` layout): with the projects root locked, writes to the session's worktree, a sibling unit worktree, the main clone and the shared `.git` were all refused, as were adding a worktree and moving a branch | Locking the projects root covers worktrees; locking only the session's worktree would not cover its git data |
| A plain copy of a worktree still points at the real `.git`: `git add`, `commit`, `stash` and `checkout -b` failed, and a commit made in the real worktree moved the copy's `HEAD` while its files stayed old | The working copy needs its own git state |
| A copy given its own git state ran those commands, kept the uncommitted changes, and was not affected by a later commit; the real branch was not affected by commits in the copy | This is the behaviour to build |
| macOS: a lock given through a symbolic link did not lock anything | Locked paths must be resolved to their real location first |
| A copy-on-write copy of this 1.8 GB worktree took 12.5 s to make and 5.2 s to delete; 71 domain tests passed in it while the original was locked | A working copy with dependencies is practical on macOS; the cost elsewhere is not measured |

**Goals.**
- A read-only session cannot create, change, delete or move a file under the projects root through any tool or shell command.
- A reviewer or verifier can run a build or test that writes into its checkout.
- A reviewer or verifier keeps seeing the commit it was started on, even while the real worktree moves on.
- No scratch folder outlives its session, apart from a crash, and then not past the next daemon start.
- The smoke test tells the reviewer to write through the shell, so it no longer depends on which tool the model picks.

**Non-goals.**
- Limiting what an agent reads, or its network access.
- Limiting writing roles (`main`, `implementer`).
- Judging commands with System One, and the agent's access to the user's `gh` login (separate change).
- Opening repositories from links (separate change, `reference-repos`).
- Offering read-only roles on agents of the `default` profile.
- Windows.

**Anti-goals.** A lock that quietly turns off. A reviewer that refutes a real defect because its build could not write.

**Known limits.**
- Work done by a process outside the sandbox is not covered, for example a container started through the Docker daemon. `opencode` also has a shared background service; in the spike `opencode acp` stayed inside the sandbox, but `ocd` was not tested.
- Files an agent writes outside its scratch folder, such as directly in `/tmp`, are not cleaned up.
- An agent that starts its own macOS sandbox inside this one fails to do so.
- The macOS tool used for this is marked deprecated by Apple.

**Existing requirements involved.**
- `session-pool` › Read-only enforcement per agent: **altered**. It names the excluded tools, the deny list and permission requests as the enforcement, for built-in tools only. The sandbox becomes the enforcement, for anything the agent runs.
- `session-pool` › Session decision: **altered**. A host without a working sandbox leaves no agent eligible for a read-only role, with a warning.
- `session-pool` › Agent smoke tests: **altered**. The reviewer step writes through the shell.
- `session-pool` › Permission policy, Claude deny list, opencode permission requests for read-only roles: unchanged. The working directory they check is the working copy for reviewers and verifiers.
- `session-pool` › Session reattach: a resumed session needs the same scratch folder and working copy.
- `skill-library`: project-directory skill delivery must reach the working copy, not the locked checkout.
- `role-prompts`: reviewers and verifiers are told that they work in a disposable copy.
- `ci-pipeline` › OS-specific tests: the macOS sandbox tests would be the first ones in `test:macos`.

## Alternatives Considered

### Alternative A: Sandbox only, no working copy
- **Approach**: lock the checkout for all four roles and give no writable copy.
- **Pros**: less code; nothing to copy or clean.
- **Cons**: a build or test that writes into the checkout fails.
- **Why not chosen**: verifiers refute what they cannot reproduce, so real defects could be dismissed.

### Alternative B: Remove the shell and offer an allowlisted command tool
- **Approach**: exclude the shell for read-only roles; livespec runs approved commands.
- **Pros**: every command is visible to livespec.
- **Cons**: an allowlist per project; each agent needs its own exclusion; an allowed test command can still write files.
- **Why not chosen**: more upkeep and no guarantee.

### Alternative C: A third-party sandbox (`nono`, `sandbox-runtime`)
- **Approach**: wrap the agent with a maintained sandbox tool or library.
- **Pros**: policy work done by others; `nono` needs no extra Linux package; both can filter the network.
- **Cons**: both are pre-1.0 and list the folders that may be written, so each agent's state and cache folders must be known; `nono` as a crate also needs a launcher binary to build and release.
- **Why not chosen**: the need here is "write anywhere except these folders", which the operating systems' own tools express directly. It stays the first candidate if the whole machine is to be locked later.

### Alternative D: Detect writes after the turn
- **Approach**: compare the git status after each turn and record a violation.
- **Pros**: smallest change.
- **Cons**: the file has already changed; ignored files and other projects are missed.
- **Why not chosen**: the requirement says unable, not detected.

## Agreed Approach

The operating system's own sandbox around the agent process, plus a disposable working copy for reviewers and verifiers (agreed 2026-12-23). It wins over A because reviews stay reliable, over B and D because it is a guarantee, and over C because it states the exact rule needed without a new dependency.

## Key Decisions

Agreed with the owner:
- Enforce once, where the agent process starts, for every agent.
- Lock the whole projects root, not only the session's project.
- Working copy for `reviewer` and `verifier`; direct reading for `shaping` and `scout`.
- A scratch folder per session, removed at session end and swept at daemon start.
- Keep System One command approval and `reference-repos` as separate changes.

Proposed here, for the owner to confirm at this gate:
- Lock the livespec data directory too, apart from the session's own scratch folder. Otherwise an agent could change livespec's database, or the reference repositories planned to live there.
- On Linux, `bwrap` must be installed by the user. Without it, or where the system forbids it, read-only roles do not run.
- The working copy is taken once, at launch, and includes untracked and ignored files so installed dependencies work. A session reviews that state only.

## Open Questions

To settle in design or by a test during apply; none changes the behaviour above:
- `pig` in the sandbox: rerun when a working provider is configured. It uses the same adapter as `pi`.
- Copy time and disk use on Linux file systems without copy-on-write.
- The worktree cases on Linux; they were tested on macOS only.
- When a session's checkout is the main clone, the working copy should leave out `.worktrees/`, which holds every other checkout.
- The working copy must stay readable if its change is removed while the session is still open.
- Whether `ocd` runs its commands inside the sandboxed process.
- Whether default Ubuntu 24.04 and later let `bwrap` run; the Linux spike used a container with relaxed security settings.
