## Context

`brainstorm.md` holds the agreed behaviour and the measurements. This file records how it is built.

Today the pool makes a `SessionConfinement` in `packages/session-pool/src/scratch/session-scratch.ts`, puts it on the request in `server/assemble.ts`, and the ACP adapter wraps the agent command with `sandbox/sandbox.ts`. Reviewers and verifiers get a copy made by `packages/repo-git/src/checkout-copy/`. Those seams stay; what is behind them changes.

## Goals / Non-Goals

**Goals:**
- Writing is refused by default, and each opened folder has one unit that decides it.
- Closed by default at every step: a missing program, an untested version or an unknown folder means no write, never an open one.

**Non-Goals:**
- As in `brainstorm.md`. Also: toolchain caches moved by environment variables, and creating missing build folders below the folder of the `.gitignore` that names them.

## Decisions

**D1. The confinement names what the project opens; the agent profile names what the agent needs.** `SessionConfinement` gets `writablePaths` and `writableFiles`: the build folders, caches and cache lock files the pool chose. nono grants folders and files by different fields. It is `public`, shared by the adapter, the fakes and the contract suite. `lockedPaths` keeps its meaning (the projects roots and the data directory) and becomes readable but not writable. State folders belong to `AgentProfile` (`sandboxAccess`), because only the profile knows the agent; the adapter joins both. *Alternative*: one list made by the pool; rejected because the pool would have to know every agent.

**D2. `nono wrap` with a generated profile file.** Direct mode leaves no extra process, so the existing kill of the process group works and stdin and stdout reach the agent unchanged. The macOS rules of D3 exist only as profile fields, so flags are not enough. `NONO_*` variables of the daemon are removed first, because `NONO_ALLOW` opens folders. The profile extends nono's `default`, whose groups already open the temporary folders and refuse credentials, shell settings and keychains. The file is written to `<data dir>/sandbox/`, which every read-only session may not write, and removed when the agent process ends; the first check of a daemon run clears leftovers. Beside the scratch folder it could be changed by a process that outlived a crash. `wrap` becomes asynchronous. Paths that do not exist are left out of the profile.

**D3. macOS rules.** `/bin/ps` runs outside the sandbox, as today. The writable paths of the confinement (build folders and caches) are opened by a rule on their path instead of `filesystem.allow`: nono resolves a granted path when it starts, so a folder swapped for a link after the last check would open the link's target. A rule compares the real place of a write with the path and opens nothing then (final review, checked with nono 0.84.0). Each opened folder (build, state, cache and keychain folders) and the scratch folder get a rule against unlinking the folder itself: without it an agent could replace `target/` with a link, and a later build outside the sandbox would write through it, or replace `~/.claude` with one, and the next session would open its target. Opened files get no such rule, because it would also refuse a save by rename; a file that is a link is not opened instead. Linux refuses to replace an opened folder without such a rule, because its parent folder is not writable.

**D4. Supported versions.** `check` reads `nono --version` and accepts the versions in one constant, `0.84.x` at first. nono is not at 1.0, and a changed default group could open or close folders without an error. Then it proves the lock as today: a write to a locked folder fails, one to an opened folder succeeds. The probe folder moves from the system's temporary folder, which is now writable, to `<data dir>/sandbox/`. *Alternative*: accept any version that passes the probe; rejected because the probe covers two folders only.

**D5. Projects below a temporary folder are refused.** The sandbox answers `objection(confinement)` with a reason when a locked path lies in a folder that nono's default opens. The pool asks after the place is ready and ends the launch or resume with a warning. The data directory is judged earlier, by the check, because the probe folder lies in it. The rule sits in the sandbox because it follows from nono's profile, and so that tests with a fake sandbox can keep using temporary folders.

**D6. Build folders are found by `@livespec/repo-git`.** One unit, `createBuildFolders`, answers the folders to open for a worktree:
1. The folders git reports as ignored and untracked (`ls-files --others --ignored --exclude-standard --directory`).
2. For each tracked `.gitignore`, the folders it names plainly, in its own folder: no wildcard, no negation, and either a trailing `/` or one of the names `target`, `dist`, `build`, `out`, `coverage`. Missing ones are created. Other names without a slash may be files, so they are not created.
3. The folders of the project setting, created when missing.

A folder of 1 or 2 is left closed when a segment of its path is `node_modules`, `.venv`, `venv` or `vendor`; or when a segment starts with a dot and is not a known build folder (`.svelte-kit`, `.next`, `.nuxt`, `.output`, `.turbo`, `.gradle`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `.zig-cache`). These are the name rules; the dot rule covers editor, agent and skill folders without naming each. A folder of 3 skips them and nothing else. Every opened folder, whoever named it, must be a real folder reached through real folders, be ignored by git itself (git also lists folders that only hold ignored files), hold no tracked file and no `.git`, and stay clear of the clone's hooks folder, because the app runs those hooks outside the sandbox. A folder inside one that was refused for git data or a failed check stays closed too: a process of an earlier session may still write in the outer one and swap the inner one for a link before nono reads the profile. The pure rules live in their own module and are tested without git.

A setting folder that fails is skipped with a warning in the session's activity; it depends on the worktree, so saving the setting cannot check it.

**D7. Caches and programs.** A table in `session-pool/src/domain/toolchains.ts` lists, per toolchain, what reviewers and verifiers may write: the download folders of cargo, Go, bun, npm, pnpm, uv and pip at their default places. Programs stay read-only: `~/.cargo/bin`, `~/.rustup`, `~/go/bin`, `~/.bun/bin`. For all four roles the home folder is readable only in part: every folder of `PATH`, the installation folder of the agent's command and of `node` (the parent of the `bin` folder that holds the real file, unless that is the home folder or `~/.local`, which nono refuses), git's configuration files as `git config --list --show-origin` names them with its global ignore and attributes files, and the toolchain folders. On Linux `/usr/libexec` and `/usr/include` are readable too: nono's default leaves them closed, and without them no C or Rust build links (found in the Linux run of Task 7).

**D8. Agent state.** Per profile, for every read-only role:

| Profile | Writable |
|---|---|
| `pi`, `pig` | `~/.pi` or `~/.pig`, `~/.cache/pi`; `~/.agents` readable |
| `opencode` | `~/.config/opencode`, `~/.local/share/opencode`, `~/.local/state/opencode`, `~/.cache/opencode` |
| `claude` | `~/.claude`, `~/.claude.json`, `~/.npm` (`npx` starts it), the macOS keychain folder |

`pi` and `pig` also get the entries of `claude`, without `~/.npm`, when the model id starts with `claude-code/`.

**D9. One flow for all four roles.** `SessionScratch.prepare` and `reopen` answer the checkout as working directory and add `writablePaths` and `writableFiles` for reviewers and verifiers. A resumed session whose scratch folder is missing gets a new one, whatever its role; a missing checkout fails the resume. The daemon then does nothing in a folder of the worktree that an outlived process can write, except looking up and creating build folders, which D6 does only through real folders. It writes skill links and excludes in the checkout as it does for scouts today; both places are locked for agents. Inside the scratch folder it only makes `tmp`, and the existing code never follows a link there.

On Linux a process that left the agent's group outlives its session, because nono has no process namespace, and keeps writing to the folder after it was renamed for removal. The removal deletes without following links; its `chmod` walk could be led to another file of the user, which is no more than the accepted limit already allows the agent itself.

**D10. Verdict `unclear`.** The word is already used for the claims of a Shaping. It leaves the finding open and not `disputed`; as the latest verdict it replaces an earlier one. The verifier's core skill stops saying "refute what you cannot reproduce".

**D11. Outdated results.** `LoopGit` gets `head(changeId)`, read with `GitPort.resolveRef` in the change worktree. The comparison sits where a result ends the dispatch, the cancel of an already completed round included; there a head that cannot be read is treated as not moved. A reviewer's result is outdated when the head differs from the round's reviewed commit when it ends; a verifier's, when it differs from the head stored at its dispatch (`headSha`, optional, so that stored dispatches still read). The message to the main agent says so and asks for a repeat. What blocks a phase does not change: `review-stale` already does that where the pack asks for a clean review. *Alternative*: hold unit merges during a review; rejected because one slow reviewer would stop every unit.

**D12. The setting.** `writableFolders` is a list of paths relative to the worktree, empty by default, part of the settings JSON. Saving refuses absolute paths, `..`, empty or `.` segments, a `.git` segment, control characters, repeated paths, and more than 50 entries. Rows without it read as an empty list, like `allowTierDown`. The page shows a text area with one path per line.

**D13. Tests.** Rules and profile building are pure and run in `task test`. `tests/os/sandbox.os.ts` runs the real `nono`; its fixtures move out of the temporary folder to `.task/os-tests/`. It holds the test of #311: a process that keeps swapping folders and links in the scratch and build folders while the session is reopened. The macOS job installs `nono` 0.84.0 from its release with a pinned checksum.

## Risks / Trade-offs

- [Linux: a session changes modes, owners or times of the user's files (nono #914)] → accepted by the owner; documented; a dirty worktree is already reported by the unit finish.
- [Linux: a process that outlives its session replaces a build folder before the sandbox of a later session starts, and that session can then write outside its folders] → accepted by the owner (2026-12-25); documented; a full fix needs a change in nono.
- [An agent or a tool needs a folder that is not listed] → it fails with a refused write; the smoke tests cover the four agents, the project setting covers worktree folders, and a new home folder needs a change here.
- [A session changes state that something unlocked reads later: extensions in `~/.pi`, settings in `~/.claude`, packages in the npm or bun cache] → smaller than today, where the whole home folder is writable; documented.
- [An ignored folder holds data, such as a local database or uploads] → it is writable for reviewers and verifiers; documented.
- [A reviewer leaves a changed program or a link in a build folder or cache, and a later `Verify` or implementer, which run outside the sandbox, execute it or write through it] → accepted with the shared build folder; documented. The lock protects the source against mistakes of a model, not against an agent that prepares an attack.
- [Another unit merges during a review, so its result is outdated and the repeat uses a round] → intended; the message says it, and the round cap raises a request to the owner.
- [Homebrew installs a newer `nono` than the supported one] → the roles stop with a reason that names the supported version.
- [A projects root that is the home folder] → nono refuses it, and the roles do not start; the README already asks for a dedicated folder.
- [Work done by a process outside the sandbox, such as the background service of `opencode`] → documented, as today.

## Migration Plan

1. Install `nono` 0.84 before the upgrade; the README and the warning say how. `bwrap` is no longer used.
2. `scout` and `shaping` sessions resume under `nono`. No stored reviewer or verifier session exists, because the app does not open them.
3. Rollback: the previous version refuses settings it does not know. Before going back, no project may have been saved with this version, or the `writableFolders` key has to be removed from `projects` and `project_settings_versions`; an `unclear` verdict has the same effect on `review_finding`.

At archive, the Purpose text of `session-sandbox` still names the working copy and is edited by hand.

## Open Questions

- `pig`, and real agents and builds on Linux, are not tested yet. The apply phase runs them where possible and records what was not tested.
