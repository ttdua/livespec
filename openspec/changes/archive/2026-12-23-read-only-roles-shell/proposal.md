## Why

Read-only roles (`shaping`, `scout`, `reviewer`, `verifier`) lose the edit and write tools but keep the shell, so any of them can still change project files. Whether that happens depends on the model (#211). The specified guarantee, "unable to complete a file edit", is therefore not met on any agent. Removing the shell is not an option, because reviewers and verifiers must run builds and tests. The operating system can refuse the writes instead, for every agent at once.

## What Changes

**Read-only enforcement**
- From: each agent withholds or denies its edit and write tools; the shell can still write.
- To: the agent process of a read-only session runs in an OS sandbox that refuses writes to every projects root and to the livespec data directory. The tool limits stay as an early signal.
- Reason: the guarantee must not depend on the model or the tool.
- Impact: breaking for hosts without a working sandbox. Linux needs `bwrap`; without it read-only roles do not launch and the session shows a warning.

**Working directory of reviewers and verifiers**
- From: the real checkout.
- To: a disposable copy with its own git state, taken once at launch.
- Reason: builds and tests must be able to write, and later commits must not shift what is under review.
- Impact: non-breaking; launch takes longer by the copy time.

**Temporary files of read-only sessions**
- From: the user's temporary directory, never cleaned by livespec.
- To: a scratch folder per session, removed when the session ends and swept at daemon start.
- Impact: non-breaking.

**Texts and tests**
- The role prompts of the four roles state what is locked and where to write; the prompt set version becomes 2.
- The smoke test asks the reviewer to write through the shell.
- `task test:macos` runs the first macOS-specific tests.

**Git hooks and start time** (added during apply, owner decision 2026-12-23)
- From: the application's git also runs hooks and templates named in `~/.gitconfig`, which a read-only session can write; a sandboxed `pi` can miss the 10 s start limit, because its extension cache is empty.
- To: only the project's own hooks run, with lefthook as the supported tool; the first answer of a runtime may take 60 s.
- Impact: hooks a user shares through `~/.gitconfig` no longer run for the application's commits and merges.

## Capabilities

### New Capabilities
- `session-sandbox`: the OS sandbox of read-only sessions, the paths it locks, the scratch folder and its cleanup, and the working copy of reviewers and verifiers.

### Modified Capabilities
- `session-pool`: *ACP client initialization*, *Session decision*, *Session assembly*, *Interrupt and stop*, *Resume after restart*, *Read-only enforcement per agent* and *Agent smoke tests*.
- `role-prompts`: *Prompt set version* (version 2) and *Role prompt* (what the four roles are told).
- `domain-contracts`: *Agent session lifecycle* (optional confinement on a session).
- `repo-workspace`: *Git CLI adapter* (no file system monitor from the user's configuration), and new: *Hooks of the project only*.
- `pi-acp`: new: *Start time limit*.
- `ci-pipeline`: *OS-specific tests* is replaced by *OS-specific test tasks*, and *Pull request workflow* by *Pull request OS tests*, because macOS-specific tests now exist and the current spec asks for the workflow from then on.

## Impact

- `packages/contracts`: optional field `confinement` on `CreateSessionRequest`.
- `packages/session-pool`: sandbox, scratch folders, adapter, launch, resume and session end; README.
- `packages/repo-git`: copying a checkout with its own git state.
- `packages/prompts`: role texts, version and fingerprint.
- `apps/web`: composition root wiring.
- `Taskfile.yml`: `test:macos`. `.github/workflows/ci.yml`: new, runs only the macOS tests on pull requests that touch them.
- No new package dependency and no database migration. New system requirement on Linux: `bwrap`.
- The app opens only `shaping` and `scout` sessions of the read-only roles today; reviewers and verifiers get their working copy as soon as something opens them through the pool.
- `crates/pi-acp`: start time limit; takes effect with the next `pi-acp` release or a local build.
- Follow-ups: #296 (`reference-repos`), #297 (`command-approval`).
