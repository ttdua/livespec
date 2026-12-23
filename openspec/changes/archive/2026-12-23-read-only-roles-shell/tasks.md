## 1. Sandbox and adapter

Blocked by: none

- [x] 1.1 Add the optional `confinement` to `CreateSessionRequest` and record it in the in-memory fake
- [x] 1.2 Build the `sandbox-exec` and `bwrap` commands from a confinement (pure)
- [x] 1.3 Add the sandbox check, which passes only when the lock is proven
- [x] 1.4 Start read-only sessions through the sandbox in the ACP adapter, with the temporary folder variables, and refuse them without a confinement

## 2. Working copy of a checkout

Blocked by: none

- [x] 2.1 Copy a checkout's files without `.git` and `.worktrees`
- [x] 2.2 Give the copy its own complete git state
- [x] 2.3 Repeat the copy when `HEAD` moves, publish it by rename, and leave nothing behind on failure

## 3. Role prompts

Blocked by: none

- [x] 3.1 State the locked files and the disposable copy in the role sections, and record prompt set version 2

## 4. Session scratch folders

Blocked by: 1

- [x] 4.1 Work out the locked paths and the scratch path of a session
- [x] 4.2 Prepare a scratch folder for a launch and find it again for a resume
- [x] 4.3 Remove scratch folders without following links, and sweep leftovers

## 5. Session pool and wiring

Blocked by: 1, 2, 4

- [x] 5.1 Leave read-only roles without candidates while the sandbox check fails, with one warning
- [x] 5.2 Launch read-only sessions with their scratch folder, and reviewers and verifiers in their working copy
- [x] 5.3 Resume with the same folder, and fail with a warning when it cannot be used
- [x] 5.4 Remove the folder when a session ends and sweep during recovery
- [x] 5.5 Wire the sandbox, the scratch folders and the checkout copy in the composition root

## 6. Real sandbox tests and CI

Blocked by: 1, 2

- [x] 6.1 Add the sandbox behaviour suite and run it from `task test:macos`
- [x] 6.2 Add the pull request workflow with `test-macos` and `ci-ok`

## 7. Smoke tests and documentation

Blocked by: 3, 5, 6

- [x] 7.1 Make the smoke reviewer write through the shell in the real sandbox
- [x] 7.2 Update the session-pool README, `README.md` and `AGENTS.md`
- [x] 7.3 Run the behaviour suite in a Linux container and the smoke tests of the agents available, and record the results

## 8. Hooks of the project only

Blocked by: 2, 5

- [x] 8.1 Turn hooks and templates of the user configuration off for every git command of the application
- [x] 8.2 Run the clone's own hooks for commits, merges and new worktrees, tested with lefthook

## 9. Start time limit of pi-acp

Blocked by: none

- [x] 9.1 Give the first command of a runtime process 60 seconds
