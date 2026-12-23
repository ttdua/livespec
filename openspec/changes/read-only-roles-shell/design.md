## Context

`brainstorm.md` holds the agreed behaviour and the first spike. This file records how it is built.

Every agent process starts at one point, `spawner.spawn` in `packages/session-pool/src/acp/adapter.ts`. The pool builds the request in `server/assemble.ts` and calls the port from `server/launch.ts` and `server/recovery.ts`. A session ends for good in `server/ending.ts`.

Further measurements for this design (2026-12-23, macOS 15.7.3 unless noted):

| Finding | Used in |
|---|---|
| A git copy that hard-links objects let the sandboxed agent corrupt an object of the real repository through the link | D5 |
| Bun's `fs.cp` took 50 s and 3.2 GB for this worktree, against 12.5 s for the system `cp` with cloning | D5 |
| A git copy that borrows objects from the clone lost its commit after the branch was deleted and old objects were pruned; a full copy kept it, and took 0.1 s for this repository (17 MB of objects) | D5 |
| A hard link from the checkout into the scratch folder or elsewhere was refused | D2 |
| macOS `mktemp` without a template ignores `TMPDIR`; `os.tmpdir()` follows it | Risks |
| Bun's recursive `rm` fails on a folder with mode `0555`; making folders writable without following links, then `rm`, worked | D9 |
| `ps` is set-uid, so macOS refuses it in a sandbox unless a rule lets it run | D2 |
| Paths through `/System/Volumes/Data`, with other letter case, through a link, or by moving a file in were all refused | D2 |
| Linux container: writing through `/proc/<pid>/root` of a process outside the sandbox was refused | D3 |
| Linux container, ordinary user: checkout, main clone, `.git`, data directory and a sibling scratch folder refused; commit in the copy and writes elsewhere worked | D3 |

## Goals / Non-Goals

**Goals:**
- One enforcement point for all agents, closed by default: a read-only request without a confinement never starts.
- Units that can be tested without an OS sandbox, plus a suite that proves the real one.

**Non-Goals:**
- As in `brainstorm.md`. Also: copying submodule git data, repository-local git config or sparse-checkout settings into the working copy.

## Decisions

**D1. The request carries the confinement; the adapter applies it.** `CreateSessionRequest` gets an optional `confinement` (locked paths, scratch folder, temporary folder). It is `public`: the port is shared by the adapter, the fakes and the contract suite. The pool decides what is locked, and the adapter only wraps the command. The adapter refuses a read-only role without a confinement, or with one that would lock nothing, so a caller that forgets it gets an error instead of an open shell. *Alternative*: let the adapter work out the paths itself; rejected because it knows neither projects nor the data directory.

**D2. macOS: `sandbox-exec` with a generated profile.** Order matters, the last matching rule wins:
1. allow by default;
2. deny writes under each locked path;
3. allow writes under the scratch folder;
4. deny unlinking (which covers renaming) the scratch folder itself and every ancestor of a locked path;
5. let `/bin/ps` run without the sandbox. It cannot write files, and build tools call it.

Paths are passed as `-D` parameters, never put into the profile text.

**D3. Linux: `bwrap`.** Always in its own user namespace (`--unshare-user`), so that a set-uid install gives no more than an ordinary one, and in its own process namespace with its own `/proc` (`--unshare-pid --proc /proc`): a child that leaves the process group outlived the session without it, and ends with it. Bind `/` with devices, bind each ancestor of a locked path onto itself (a mount point cannot be renamed), bind the locked paths read-only, bind the scratch folder writable, drop all capabilities, and die with the parent. The process group stays the same, so the existing group kill works. *Alternative*: Landlock through a helper binary; rejected in `brainstorm.md` (Alternative C).

**D4. The probe proves the lock.** Finding the program is not enough: Ubuntu may forbid user namespaces. The check runs a small command in a temporary folder and passes only if the locked write failed and the scratch write worked. Success is kept for the life of the daemon, together with the program that passed: every session starts through that same file, so a `bwrap` placed earlier on `PATH` later on is not used. Failure is checked again at the next launch, so installing `bwrap` needs no restart.

**D5. The working copy is made by a unit in `@livespec/repo-git`.** It copies the top-level entries except `.git` and `.worktrees` with the system `cp` (`-cRp` on macOS, `-a --reflink=auto` on Linux), so file systems that support it share blocks. The git state is a `--mirror --no-hardlinks` clone of the common git directory turned into an ordinary repository: same refs, `HEAD`, index and `info/exclude`, the source's `origin` URL and branch upstream, and the same disabled push URL as every clone. The copy is built beside its final name and renamed when complete. If the branch or commit of the source's `HEAD` changed meanwhile, it is built again, at most three times. *Alternatives*: a git worktree (writes into the locked `.git`, has no uncommitted files or dependencies); borrowed objects (`--shared`; faster for very large repositories, but a prune in the clone breaks the review).

**D6. Scratch folders live under the projects root, not the data directory.** The path is `<projects root>/.livespec/<8 hex of the data directory's hash>/<session id>/`, holding `tmp/` and, for reviewers and verifiers, `work/`.
- The macOS data directory contains a space (`Application Support`), which breaks some build tools.
- The same volume as the checkout makes cloned copies possible.
- Repository owners cannot start with a dot, so the name cannot collide with a project.
- The hash keeps two daemons that share a projects root from sweeping each other's folders.

The brainstorm assumed the data directory; the behaviour agreed there does not change.

**D7. Locked roots.** The configured projects root plus the root of every stored project, because a project keeps its path when the setting changes. All are resolved to real paths. The real location of each is remembered for the life of the daemon; when it changes, read-only sessions do not start until a restart, because a session can replace a link that leads to a root and so move the lock away. A path that does not exist is skipped. A checkout outside every root is refused.

**D8. Pool flow.** Launch: sandbox check in the eligibility step, then slot, then scratch, then assembly with the working copy as directory, then create. Stop and launch share the session's serial chain, so a stop during the copy would wait for the agent to start; the pool therefore notes the stop request before queueing it, and the launch looks at it after the copy. The pool also records the id of every session it moves to `starting` in this run. Recovery reads the row again inside the chain and skips a session that is recorded there or has already ended. Being watched is not enough as a sign: a launch stopped during its copy is never watched. `SessionRecord.cwd` keeps the real checkout, so successors and scouts copy from the right place. Resume uses the existing folder: a missing working copy fails the resume rather than making a new one, which would show the session a different state. The folder is looked up by session id under every root, so a changed root does not lose it, and the agent and the skill library find the same directory again.

Before a resume the daemon runs git and writes skill excludes in the copy, outside the sandbox, on files the agent controlled. So the resume first requires `work`, `work/.git` and `work/.git/info` to be real folders, `info/exclude` to be a real file with one link and a bounded size, or absent, and no `work/.git/commondir`. Git walks up to an outer repository when it cannot use `work/.git`, and the agent can place one in the scratch folder, so `HEAD` must be sound and `objects` and `refs` must be real folders the daemon can search. That is asked of the system (`access`), not read from the mode, because a macOS access list can deny it while the mode looks right; an agent used exactly that to make the daemon write into the checkout in the Task 4 review.

**D9. Removal does not hold up the session's end.** Deleting takes seconds, so `endSession` starts it and does not wait; disposing the pool does. A failed or cut-off removal is logged and picked up by the sweep. The folder is first renamed inside the locked installation folder. On macOS that takes the write access from any process of the session that is still running, because the sandbox judges by path; on Linux the process namespace has already ended them. Then folders are made writable (Go's module cache, for example) by a walk that never follows links, because it runs outside the sandbox on files an agent made, and the tree is deleted. A renamed folder left by a crash is removed by the next sweep whatever its session's state.

The sweep reads the session's state when it reaches each folder, not from a list taken earlier, so a launch that starts meanwhile keeps its folder. `starting` leftovers of the previous run are removed by the recovery that fails them.

**D10. Tests.** Command building is pure and runs in `task test`. The behaviour suite for the real sandbox is written against the current platform; `task test:macos` runs it on macOS. `ci-pipeline` keeps macOS as the only OS with OS-specific tests, so on Linux the same file is run in a container during verification, with the command in the package README. The file name ends in `.os.ts`, which `bun test` does not discover.

**D11. Pull request workflow.** `ci-pipeline` already requires one once an OS-specific test exists. `ci.yml` has a `changes` job that compares paths with `git diff` through a task, `test-macos`, and `ci-ok`. No third-party action is added.

**D12. Only the project's hooks.** The runner turns hooks and templates off for every git command (`core.hooksPath=/dev/null`, empty `init.templateDir`, and `hook.<event>.enabled=false` for every hook event git knows, because git 2.54 and later also read hooks from configuration files; the switch leaves the hooks folder working), so a new command is safe by default. Commit, merge, fast-forward and adding a worktree name the clone's own hooks folder instead: `core.hooksPath` of the clone's local configuration, else `<common git dir>/hooks` as an absolute path, because a worktree's `.git` is a file. A read-only session cannot write the clone's git folder; a project whose own `core.hooksPath` leads outside the locked paths is a documented limit. Git 2.54.0 does not know the switch by event; switching off by name was rejected, because a conditional include hides the names. Turning all hooks off was rejected: lefthook would then not run for the commits and merges the application makes. `push` keeps `--no-verify`, because the hook would see the token. Installing hooks after a clone, running `pre-push` commands in Verify and the 60 s limit for a commit with slow hooks are a separate change.

**D13. Start limit in `pi-acp`.** The first command after a start gets 60 s; the others keep 10 s. So that a stop or the daemon's shutdown does not wait that long, the ACP adapter ends an agent that is still starting when its session is closed, and the pool asks for that before it waits on the session's chain. Sharing pi's cache folder with the scratch folder would be faster (1 s instead of 5 s), but it depends on where pi's loader keeps its cache.

## Risks / Trade-offs

- [A process outside the sandbox does the write, for example through Docker, `launchctl` or an already running server] → documented limit; #297 covers judging such commands.
- [A session writes configuration outside the locks that something unlocked reads later: `~/.gitconfig` (filters, signing program), shell or agent settings in the home folder, a program early on `PATH` before a daemon restart] → every git command of the daemon ignores `core.fsmonitor`, hooks and templates from there (not the git that a project's verify command calls); the rest is a documented limit, for the owner to decide.
- [On macOS a process that outlives a daemon crash can still change a working copy while its session is resumed] → the exclude file is opened without following a link; the rest has to be closed before the app opens reviewers (issue to be opened with the owner's approval).
- [Apple removes `sandbox-exec`] → the probe fails, read-only roles stop with a warning, and only the macOS command builder has to change.
- [Default Ubuntu 24.04+ blocks `bwrap`] → the warning gives the reason; the README names the setting.
- [A projects root that contains the agents' own state folders, such as the home directory, would lock those too] → agents fail to start; the README says to use a dedicated folder, as the default does.
- [Copying a large checkout without block sharing is slow and takes real disk space] → it happens once per reviewer or verifier; the duration is logged.
- [Socket paths under a long temporary folder can pass the OS limit of about 104 bytes] → folder names are kept short.
- [An agent that starts its own macOS sandbox fails] → none of the tested agents did in the spike.
- [Temporary files of macOS `mktemp` without a template land in the user's own temporary folder and are not cleaned] → documented; it is not a locked path.
- [Stopping a session or the daemon waits for a running copy, and the scheduler starts nothing else meanwhile] → accepted while nothing opens reviewers. Before the app opens them, the copy needs a cancel signal and has to run outside the scheduler's pass (issue to be opened with the owner's approval).
- [Scratch folders under a root that no setting and no project names any more are not swept] → delete by hand; documented.
- [Stdio MCP servers run inside the sandbox and cannot write to locked paths] → intended.

## Migration Plan

No data migration. Sessions of `shaping` and `scout` resumed after the upgrade get a scratch folder and the sandbox. Rollback is the previous version; leftover `.livespec` folders under the projects root can be deleted by hand.
