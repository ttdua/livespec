## 1. Sandbox with nono

Blocked by: none

- [ ] 1.1 Add `writablePaths` to `SessionConfinement` and refuse a confinement whose writable paths would open a locked path
- [ ] 1.2 Build the `nono` profile from the confinement and the agent's access: readable and writable paths, the `ps` exception, the rules that pin opened folders, the keychain
- [ ] 1.3 Add the agent state folders to the profiles, and the readable toolchain, `PATH` and git configuration paths
- [ ] 1.4 Replace the check: `nono` on `PATH`, supported version, proof of the lock in the data directory, and the objection to projects in a temporary folder
- [ ] 1.5 Start agents through `nono wrap`, with the profile file written to the data directory and removed when the agent ends; wire it in the app

## 2. Build folders of a worktree

Blocked by: none

- [x] 2.1 Write the pure rules: folders a `.gitignore` names plainly, and folders the automatic rule leaves closed
- [x] 2.2 Find, create and check the build folders of a worktree with git, setting folders included

## 3. Writable folders setting

Blocked by: none

- [x] 3.1 Add `writableFolders` to the project settings with its validation, default and reading of older rows
- [x] 3.2 Add the `Writable folders` section to the project settings page
- [x] 3.3 Add the journeys of the section and record their cache

## 4. Verdict unclear and outdated results

Blocked by: 3

- [ ] 4.1 Accept, store and read the verdict `unclear`
- [ ] 4.2 End a verification on `unclear`, and say in the message when a review or verification is outdated

## 5. Role texts

Blocked by: 4

- [ ] 5.1 Tell reviewers and verifiers where they work and when to answer `unclear`, in the role prompts, core skills and the reviewer's task; prompt set version 4

## 6. Work in the worktree instead of a copy

Blocked by: 1, 2, 3

- [ ] 6.1 Give reviewers and verifiers the checkout as working directory, with build folders and caches opened, at launch and on resume
- [ ] 6.2 Show skipped setting folders and refused places as warnings
- [ ] 6.3 Remove the checkout copy and the checks of a reused copy
- [ ] 6.4 Wire the build folders and the setting in the app

## 7. Real sandbox tests and documentation

Blocked by: 5, 6

- [ ] 7.1 Rewrite the macOS sandbox tests for `nono`, with the test of a process that outlives its session
- [ ] 7.2 Install a pinned `nono` in the macOS job and adapt the path filter
- [ ] 7.3 Adapt the smoke tests and run them with the real agents
- [ ] 7.4 Run the sandbox tests on Linux in a container
- [ ] 7.5 Update the READMEs: requirements, writable folders, known limits
