# Read-only Roles in the Worktree Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Reviewers and verifiers build and test in the change's worktree under `nono`, with the source locked and no copy made.

**Architecture:** The pool asks `SessionScratch` for a place: the checkout, the scratch folder and, for reviewers and verifiers, the build folders found by `@livespec/repo-git` and the toolchain caches. The ACP adapter joins that confinement with the state folders of the agent profile, writes a `nono` profile file and starts the agent through `nono wrap`. The checkout copy is deleted.

**Tech Stack:** TypeScript on Bun 1.5, `bun:test`, system `git`, `nono` 0.84, SvelteKit 3, Valibot, e2e Army, go-task, GitHub Actions.

## Global Constraints

- Follow `AGENTS.md`: tests live outside `src/`; test first; exact versions; no new package dependency; no lint suppression without an approved entry.
- Read and apply `coding-standards`; `svelte-coding-standards` for Task 3; `e2e-army-testing` for the journeys.
- No comment in production code except JSDoc that tells the caller what a declaration does.
- No database migration. The new setting and verdict live in existing JSON columns.
- Logs and warnings name steps, codes, ids and paths relative to the worktree. They never hold environment values, tokens or agent output beyond the check's first stderr line (200 characters).
- Every path handed to `nono` is absolute and real. Nothing the daemon does in a folder an agent can write may follow a symbolic link.
- Supported `nono` versions: `0.84.x`. SHA-256 of `nono-v0.84.0-aarch64-apple-darwin.tar.gz`: `7979b3eeb3d3c13338e55ddeb05a2a9208cd637567c4bc16be28c377cdc5527a`.
- Commit after each task with a Conventional Commit.

## Review Focus

- An outliving process puts a link where a missing build folder is about to be created → nothing is created behind it: Task 2, Task 7.
- Folder names with spaces, non-ASCII letters or a leading `-` are found, opened and pinned → Task 2 (search), Task 1 (profile text), Task 7 (behaviour).
- A quote or backslash in a path cannot break out of a macOS rule string → Task 1.
- A repository with no `.gitignore`, or a checkout that is the main clone with `.worktrees/` → no worktree folder is opened, the session starts: Task 2.
- An agent command that does not exist still fails the launch, although `nono` itself starts → Task 1.

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `SessionConfinement` (`@livespec/contracts`) | modified | adds `readonly writablePaths: readonly string[]` (folders) and `readonly writableFiles: readonly string[]`: absolute, real, existing paths besides `scratch` that stay writable | yes |
| `SandboxAccess` (`session-pool/src/domain/sandbox-access.ts`) | new | `{ readonly write: readonly string[]; readonly writeFiles: readonly string[]; readonly read: readonly string[]; readonly keychain: boolean }`; paths may start with `~/` | no |
| `AgentProfile` (`session-pool/src/domain/profiles.ts`) | modified | adds `sandboxAccess(modelId: string): SandboxAccess` | no |
| `HostPaths` (`session-pool/src/sandbox/host-paths.ts`) | new | `{ readonly read: readonly string[]; readonly readFiles: readonly string[] }`, answered by `hostPaths(o: { home: string; path: string; command: string; gitConfigFiles(): Promise<readonly string[]> }): Promise<HostPaths>` | no |
| `TOOLCHAIN_CACHES`, `TOOLCHAIN_READS` (`session-pool/src/domain/toolchains.ts`) | new | `{ readonly write: readonly string[]; readonly writeFiles: readonly string[] }` and `readonly string[]`, by platform through `toolchainCaches(platform)`, exported by the package root; values in Task 1 | no |
| `nonoProfile` (`session-pool/src/sandbox/profile.ts`) | new | `(i: { platform: "darwin" \| "linux"; home: string; confinement: SessionConfinement; access: SandboxAccess; host: HostPaths }) => NonoProfile`; pure, the JSON object of the profile file | no |
| `isLockingConfinement` | modified | also false when a writable path or file equals or contains a locked path, or is not normalised | no |
| `existingPaths`, `existingOwnFiles` (`session-pool/src/sandbox/existing-paths.ts`) | new | both `(paths: readonly string[], home: string) => Promise<readonly string[]>`. The first expands `~/`, resolves links and drops what does not exist; the second is for writable files and drops links and everything that is no regular file. They are used for agent access, host paths and, exported by `@livespec/session-pool/server`, for the caches | no |
| `noAgentSandbox` (`@livespec/session-pool/acp`) | new | `(reason: string) => AgentSandbox` whose `check` fails with it and whose `wrap` rejects | no |
| `spawnConfined` (`session-pool/src/acp/confined-spawn.ts`) | new | `(deps: Pick<AcpAgentSessionsDeps, "sandbox" \| "spawner">, a: { own: AgentCommand; cwd: string; env: Record<string, string>; confinement: SessionConfinement; access: SandboxAccess; ended(): boolean }) => Promise<AgentProcess \| undefined>`: wraps, answers `undefined` without spawning when `ended()` is true by then, sets the three temporary variables, spawns, releases the profile when the process ends or does not start | no |
| `temporaryFolderObjection` (`session-pool/src/sandbox/confinement.ts`) | new | `(c: SessionConfinement, platform: "darwin" \| "linux") => string \| undefined` | no |
| `AgentSandbox` | modified | `{ check(): Promise<SandboxCheck>; objection(c: SessionConfinement): string \| undefined; wrap(a: AgentCommand & { path: string }, c: SessionConfinement, access: SandboxAccess): Promise<WrappedCommand> }`, `path` being the `PATH` the agent gets with `WrappedCommand = AgentCommand & { release(): Promise<void> }` (never rejects) | no |
| `createAgentSandbox` | modified | `(o: { dataDir: string; env: Readonly<Record<string, string \| undefined>> (added in Task 6: a package may not read process.env); home?: string; platform?: NodeJS.Platform; which?(name: string): string \| null; run?: SandboxRunner; gitConfigFiles?(): Promise<readonly string[]> }) => AgentSandbox` | no |
| `SandboxRunner` | modified | `(a: AgentCommand & { cwd: string }) => Promise<{ code: number \| null; stdout: string; stderr: string }>` | no |
| `openableCaches` (`@livespec/session-pool/server`) | new (Task 6: keeps the lock rule in one place; replaces the export of `existingPaths`) | `(caches, home: string, lockedPaths: readonly string[])` answers the cache folders and files that may be opened | no |
| `SandboxRefusal` (`session-pool/src/sandbox/refusal.ts`) | new (added in Task 1 review: a refused agent folder has to reach the user) | error `wrap` rejects with; the port error carries `details.sandboxRefusal` with the reason | no |
| `HostPaths`, readable access | deviation, Task 1 | reading grants name a linked path as written and as its real path, because git and agents open the link name; `spawnConfined` has an extra `spawned(proc)` called in the turn of the spawn | no |
| Profile file | new | `<data dir>/sandbox/<uuid>.json`, mode `0600`, folder `0700`; deleted by `release()`, leftovers at the first `check()` | no |
| `BuildFolders` (`@livespec/repo-git`) | new | `{ open(worktree: string, extra: readonly string[]): Promise<{ readonly folders: readonly string[]; readonly refused: readonly RefusedFolder[] }> }`, `RefusedFolder = { readonly folder: string; readonly reason: "not-ignored" \| "tracked-files" \| "link" \| "not-a-folder" \| "git-data" \| "failed" }`; `folders` absolute and real, `refused` names setting folders, and found folders refused with `git-data` or `failed` (final review: a silent closing cannot be cleaned up); never rejects | no |
| `createBuildFolders` (`@livespec/repo-git`) | new | `(o?: { exec?: ExecConfig }) => BuildFolders` | no |
| `plainFolders`, `isLeftClosed` (`repo-git/src/build-folders/rules.ts`) | new | `(gitignore: string) => readonly string[]`; `(folder: string) => boolean`, both on paths relative to the worktree | no |
| `ProjectSettings` (`@livespec/projects`) | modified | adds `writableFolders: readonly string[]` | yes |
| `ProjectSettingsView.project` (`apps/web`) | modified | adds `readonly writableFolders: readonly string[]` | no |
| `setWritableFolders` (`project-settings.remote.ts`) | new | form of `{ projectId; expectedVersion; folders: string }`, one path per line | no |
| `Verdict` (`@livespec/reviews`), `LoopFinding.verdicts`, `FindingVerdict`, `ReviewEnd` (`@livespec/fix-loop`) | modified | verdict `"confirmed" \| "refuted" \| "unclear"` | yes |
| `LoopGit` | modified | adds `head(changeId: ChangeId): Promise<string>`; `loopGitOf` reads `git.resolveRef(changePath(ref), "HEAD")` | no |
| `ReviewDispatch.work` of kind `verifier` | modified | adds `readonly headSha?: string` | no |
| `ReviewEnd` of kinds `completed` and `verified` | modified | adds `readonly outdated?: true` | no |
| `ScratchPlace` | modified | adds `readonly warnings: readonly string[]` | no |
| `SessionScratchDeps` | modified | drops `copyCheckout`; adds `openFolders(s: ScratchOwner, lockedPaths: readonly string[], checkoutRoots: readonly string[]): Promise<{ readonly paths: readonly string[]; readonly files: readonly string[]; readonly warnings: readonly string[] }>` | no |
| `ScratchOwner` | modified | `Pick<SessionRecord, "id" \| "role" \| "cwd" \| "projectId">` | no |
| `CheckoutCopier` and its exports | removed | — | no |
| `PROMPT_SET_VERSION` | modified | `4` | no |
| `.github/actions/setup-nono` | new | composite action; installs 0.84.0 for macOS arm64 after checking the SHA-256 | no |

---

## Task 1: Sandbox with nono — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Very Hard
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/agent-session/port.ts`, `packages/contracts/tests/ports/agent-session/fake.test.ts`
- Create: `packages/session-pool/src/domain/{sandbox-access,toolchains}.ts`, `packages/session-pool/src/sandbox/{profile,host-paths,profile-files,existing-paths}.ts`, `packages/session-pool/src/acp/confined-spawn.ts`
- Modify: `packages/session-pool/src/{index,server/index,server/deps}.ts`
- Modify: `packages/session-pool/src/sandbox/{check,sandbox,confinement}.ts`, `packages/session-pool/src/domain/profiles.ts`, `packages/session-pool/src/acp/{adapter,index}.ts`, `packages/session-pool/src/server/{read-only,launch,recovery}.ts`, `packages/session-pool/src/scratch/session-scratch.ts` (`writablePaths: []` only)
- Delete: `packages/session-pool/src/sandbox/command.ts`, `packages/session-pool/tests/sandbox/command.test.ts`
- Modify: `apps/web/src/lib/server/composition/wire-sessions.ts`
- Test: `packages/session-pool/tests/sandbox/{profile,host-paths,existing-paths,check,confinement}.test.ts`, `packages/session-pool/tests/domain/sandbox-access.test.ts`, `packages/session-pool/tests/acp/{adapter.test,test-support}.ts`, `packages/session-pool/tests/server/{launch,recovery,pool-listeners}.test.ts`, `packages/session-pool/tests/fakes/{agent-sandbox,session-scratch}.ts`, `packages/session-pool/tests/scratch/session-scratch.test.ts`, `packages/session-pool/tests/acp/smoke/{agents.smoke.test,support}.ts`, `tests/os/sandbox.os.ts`, `tests/web/composition/sessions.test.ts`

**Interfaces:**
- Produces: `SessionConfinement.writablePaths`, `AgentSandbox`, `createAgentSandbox`, `toolchainCaches(platform)`, `passThroughSandbox()` with a settable `refusal: string | undefined` that `objection` answers.

- [ ] **Step 1:** In `fake.test.ts` › "Confinement is recorded", add `writablePaths: ["/p/app/target"]` and `writableFiles: ["/h/.cargo/.package-cache"]` and expect them unchanged. Run `task lint:types`: fails. Add the fields with JSDoc; every maker of a confinement passes `[]`, and the exact expectations in `session-scratch.test.ts` follow. Pass.
- [ ] **Step 2:** `confinement.test.ts`: `isLockingConfinement` is false for a writable path or file equal to a locked path, above one, relative, or holding `..`; true for one below a locked path. `temporaryFolderObjection` answers `the projects lie in a temporary folder` for locked `/tmp/projects`, `/private/tmp/projects`, and on `darwin` `/private/var/folders/x/projects`; `undefined` for `/u/x/projects`, and on `linux` for `/var/folders/x`. Fail, implement, pass.
- [ ] **Step 3:** `sandbox-access.test.ts` against `profileFor(...).sandboxAccess(modelId)` with the table of design D8: `pi` with `openai/gpt-6` has `keychain: false` and no `~/.claude`; `pi` with `claude-code/claude-haiku-4-5` has `keychain: true`, `~/.claude` in `write` and `~/.claude.json` in `writeFiles`, and no `~/.npm`; `claude` has `~/.npm`; the `default` profile is empty. Fail, implement, pass.
- [ ] **Step 4:** `profile.test.ts` for `nonoProfile` with home `/u/x`, locked `/u/x/projects` and `/u/x/data`, scratch `/u/x/projects/.livespec/i/s`, writable `/u/x/projects/a/target`:
  - `extends` is `default`; `groups.exclude` holds `dangerous_commands`, `dangerous_commands_macos` and `dangerous_commands_linux` (they refuse start commands such as `rm` by name and lock nothing).
  - `filesystem.allow` holds scratch, writable paths and expanded `access.write`; `filesystem.allow_file` holds `writableFiles` and `access.writeFiles`; `filesystem.read` holds the locked paths, `access.read` and `host.read`; `filesystem.read_file` holds `host.readFiles`. No locked path is in `allow`.
  - `keychain: true` on `darwin` adds `/u/x/Library/Keychains` to `allow` and to `filesystem.bypass_protection`; on `linux` and with `false` neither holds it.
  - `darwin`: `unsafe_macos_seatbelt_rules` is exactly the `ps` rule and one `(deny file-write-unlink …)` with a `literal` for scratch, each writable path, each folder of `access.write` and, with `keychain: true`, the keychain folder, and none for a file. The keychain folder goes through `existingPaths` first, so that `allow`, `bypass_protection` and the rule name the same real path. `linux`: the field is absent.
  - A path with a space, `é`, `"` and `\` appears in the rule as a string with `"` and `\` escaped; a path with a control character makes `nonoProfile` throw.
- [ ] **Step 5:** Implement `profile.ts`. Pass.
- [ ] **Step 6:** `host-paths.test.ts` with real temporary folders: `read` holds each existing folder of `PATH`, the parent of the `bin` folder that holds the real file of the command and of `node`, `TOOLCHAIN_READS` that exist, and for a script without a `bin` folder the folder of its real file; it never holds the home folder, `/` or `~/.local` itself; `readFiles` holds the existing files of `gitConfigFiles()`. A `gitConfigFiles` that rejects gives an empty list. The default one runs `git config --global --includes --list --show-origin -z` and takes the `file:` origins. Implement. Pass.
- [ ] **Step 7:** Values of `toolchains.ts`, all below `~`:
  - `write`, both platforms: `.cargo/registry`, `.cargo/git`, `go/pkg/mod`, `.bun/install/cache`, `.npm`; `darwin`: `Library/Caches/go-build`, `Library/Caches/pip`, `Library/Caches/pnpm`, `Library/pnpm/store`, `.cache/uv`; `linux`: `.cache/go-build`, `.cache/pip`, `.cache/pnpm`, `.local/share/pnpm/store`, `.cache/uv`.
  - `writeFiles`: `.cargo/.package-cache`, `.cargo/.package-cache-mutate`, `.cargo/.global-cache`.
  - `TOOLCHAIN_READS`: `.cargo/bin`, `.cargo/config.toml`, `.rustup`, `.bun`, `go/bin`, `.local/share/uv`.
  Test: no `write` entry equals or contains an entry of `TOOLCHAIN_READS`, except that `.bun` may contain one.
- [ ] **Step 8:** `check.test.ts`, with `run` faked and `dataDir` a fresh folder below `.task/sandbox-check/`, because a data directory in a temporary folder fails the check. The first `run` of a check is `nono --version`:
  - "Host without nono" → `nono is not installed`, on `darwin` and `linux`, `run` not called.
  - "Untested version": stdout `nono 0.85.0` → `nono 0.85.0 is not supported, install 0.84.x`, `run` called once. Output without a version → `the version of nono is unknown`.
  - Keep "Unsupported platform", "Sandbox that does not lock", "Fixed host is noticed" (now two runs per check) and the stderr cut; the program that passed is the one `wrap` uses.
  - The probe folder lies in `<dataDir>/sandbox/` and is gone afterwards; a leftover `<dataDir>/sandbox/x.json` is gone after the first check.
  - A data directory in a temporary folder fails before the probe with `the data directory lies in a temporary folder`.
- [ ] **Step 9:** Implement `check.ts`, `sandbox.ts` and `profile-files.ts` (write with mode `0600` in a folder of mode `0700`, remove, clear). `wrap` answers command `nono` (the proven path) with arguments `--silent wrap --profile <file> -- <command> <args>`. `existingPaths` and `existingOwnFiles` filter every list before `nonoProfile` builds the profile; test that a `writeFiles` entry that is a link is left out together with its target. `wrap` without an earlier `check` looks `nono` up itself, and it rejects when an `access` path equals or contains a locked path. Test both, and: `wrap` writes the file, `release()` removes it, and a second `release()` is fine. Pass.
- [ ] **Step 10:** Adapter tests: `wrapped` of the fake holds `{ confinement, access }` with the `SandboxAccess` of the session's profile and model, on `create` and in "Resumed session is sandboxed" on `resume`, writable paths included; the profile file is released when the agent exits, when setup fails and when `spawn` throws; a command that does not exist, wrapped as `/usr/bin/env <missing>`, fails `create` and leaves no process; a `close` while the fake's `wrap` is held spawns nothing, releases the profile and answers `closed`. Implement `spawnConfined` and call it from `adapter.ts` (it is awaited; a `starting.ended` meanwhile releases and answers `closed`). Pass.
- [ ] **Step 11:** Pool tests: in `launch.test.ts` "Projects root below the temporary folder" (fake `refusal` set → session `failed`, one warning `read-only roles cannot run here: the projects lie in a temporary folder`, no request at the port), and the same for a resume in `recovery.test.ts`. Change the reason text of the existing tests to `nono is not installed`. Implement: `SessionPoolDeps.sandbox` becomes `Pick<AgentSandbox, "check" | "objection">`; `launch.ts` and `recovery.ts` ask `objection` once the place is ready. Pass.
- [ ] **Step 12:** Wire `createAgentSandbox({ dataDir })` in `wire-sessions.ts`, and `noAgentSandbox("no data directory")` without one; `sessions.test.ts` reads the new shape of `wrapped`.
- [ ] **Step 13:** Keep `sandbox.os.ts` and the smoke test compiling and passing on macOS: move their fixtures below `.task/os-tests/` and `.task/smoke/` (ignored by git, outside the temporary folders), await `wrap`, and aim the control writes at `/tmp`. Task 7 adds the new behaviour tests. The macOS CI job has no `nono` before Task 7, so no pull request is opened earlier. Install `nono` 0.84 locally first (`brew install nono`; ask the owner before installing). Run `task test:os`, `bun test packages/session-pool packages/contracts tests/web` and `task lint`. Commit `feat(session-pool): run read-only sessions under nono`.

---

## Task 2: Build folders of a worktree — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/repo-git/src/build-folders/{rules,real-folders,candidates,build-folders}.ts`
- Modify: `packages/repo-git/src/index.ts`
- Test: `packages/repo-git/tests/build-folders/{rules,build-folders}.test.ts` (real git, helpers of `tests/support/temp.ts`)

**Interfaces:**
- Produces: `createBuildFolders`, `BuildFolders`, `RefusedFolder`.

- [ ] **Step 1:** `rules.test.ts`:
  - `plainFolders("target/\n/dist\nbuild\nnotes\n*.log/\n!keep/\n# x/\nout/gen/\n a b/\n\\#odd/\n../up/\n")` is `["target", "dist", "build", "out/gen", " a b"]`, in file order: names keep inner and leading spaces, trailing unescaped spaces are cut, and a line with a backslash, a wildcard (`*?[`), a negation, or a `..` segment is left out.
  - `isLeftClosed` is true for `node_modules`, `a/node_modules/.cache`, `.venv`, `venv`, `vendor/x`, `.husky/_`, `.claude`, `.agents/skills`, `.worktrees`, `.idea`; false for `target`, `apps/web/.svelte-kit`, `.next`, `-x`, `dist é`.
- [ ] **Step 2:** Implement `rules.ts` with the lists of design D6. Pass.
- [ ] **Step 3:** `build-folders.test.ts`, named after the spec's scenarios: "Ignored folders are opened", "Missing folder is created" (top level and `apps/web`), "Names that may be files are not created", "Folder that would stay locked is not created", "Folder with ignored files only", "Git cannot list the folders" (an `exec` runner that fails), "Setting cannot open the hooks folder" (`reason: "git-data"`), "Folder with a tracked file stays locked", "Linked build folder stays locked" (also with a link as the parent of a missing folder: nothing appears behind it), "Setting opens a folder the rule leaves out" (`refused` is `[{ folder: "src", reason: "not-ignored" }]`). Add: a folder that holds a nested `.git` is left out; `core.hooksPath` set to `out/hooks` leaves `out` out; no `.gitignore` gives no folder; a main clone with `.worktrees/` excluded gives none for it; names `-x` and `dist é` are found. In every test `git status --porcelain` is the same before and after.
- [ ] **Step 4:** Implement:
  - `real-folders.ts`: `ensureFolderWithin(root, path)` walks one segment at a time from the real worktree, `mkdir` when missing, `lstat` after it, and answers `undefined` at the first link or non-folder.
  - `candidates.ts` on `GitExec`: `ls-files --others --ignored --exclude-standard --directory -z` for folders (entries ending in `/`); `ls-files -z -- .gitignore "**/.gitignore"` for tracked ignore files, each read without following a link and at most 1 MiB; name rules applied.
  - `build-folders.ts`: each candidate and setting folder, before anything is created, must pass `check-ignore -q -- ./<folder>/` (one call each, at most 8 at a time; `GitExec` has no stdin, and `ls-files --directory` also lists folders that are not ignored themselves) and give nothing for `ls-files -z -- ":(literal)<folder>/"`; the hooks folder comes from `projectHooksPath`. Answer folders without those inside another opened one.
- [ ] **Step 5:** Run `bun test packages/repo-git` and `task lint`. Commit `feat(repo-workspace): find the build folders of a worktree`.

---

## Task 3: Writable folders setting — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/projects/src/domain/writable-folders.ts`
- Modify: `packages/projects/src/domain/{values,validate-settings}.ts`
- Test: `packages/projects/tests/domain/{validate-settings,project-settings}.test.ts`, `packages/projects/tests/store/repositories.test.ts`
- Create: `apps/web/src/lib/features/settings/components/WritableFoldersSection.svelte`, `apps/web/src/lib/features/settings/hooks/use-writable-folders.svelte.ts`, `apps/web/src/lib/features/settings/domain/folder-lines.ts`
- Modify: `apps/web/src/lib/features/settings/{components/ProjectSettingsPage.svelte,schemas/project-settings.schema.ts,remote/project-settings.remote.ts,server/project-settings.service.ts}`
- Test: `tests/web/settings/{folder-lines,schemas,project-settings.service}.test.ts`, `packages/projects/tests/testing/repository-contract.ts`, `tests/web/projects/support.ts`, `tests/web/composition/loop-adapters.test.ts` and other literal `ProjectSettings` values that no longer type-check
- Modify: `apps/web/src/lib/features/dev-fixture/server/settings-reset.ts` with its test in `tests/web/dev-fixture/`
- Create: `tests/journeys/settings-writable-folders.journey.ts`; modify `tests/journeys/settings-areas.journey.ts`; recordings in `.e2e/cache/`

**Interfaces:**
- Produces: `ProjectSettings.writableFolders`.

- [ ] **Step 1:** Domain tests named after the spec: "Folders are saved" (changed names `["writableFolders"]`), "Unsafe folders are refused" (issue paths `settings.writableFolders.0`, `.1`, `.2`, `.3`, `.5`), "Settings from before the field"; also not an array, a non-string entry, a backslash, a trailing `/`, `.`, and 51 entries (issue at `settings.writableFolders`). The defaults test expects `[]`. Fail.
- [ ] **Step 2:** Implement `checkWritableFolders(c: IssueCollector, path: string, value: unknown): readonly string[] | undefined` and register it. A stored value without the key reads as `[]`, like `allowTierDown`. Pass.
- [ ] **Step 3:** `folder-lines.test.ts`: `toFolders(" a \r\n\n b/c\n")` is `["a", "b/c"]`; `toLines(["a", "b/c"])` is `"a\nb/c"`; `folderIssues(["../x"], issues)` turns an issue at `settings.writableFolders.0` into text that starts with `../x: `. Schema test: `folders` up to 60 000 characters. Service test: the view holds `writableFolders`. Implement.
- [ ] **Step 4:** Build the section after `RuntimeToolsSection`: heading `Writable folders`, the text `Reviewers and verifiers may write to these folders of the worktree, besides the build folders git ignores.`, a labelled text area `Folders, one per line`, button `Save folders`. `setWritableFolders` calls `projects.changeSettings` through `edit`. A refused save keeps the entered text and lists the issues with their path. Run the Svelte autofixer of `svelte-code-writer`.
- [ ] **Step 5:** The fixture reset puts `writableFolders` of the seeded projects back to `[]`, next to the pack; test it. Journeys: "Writable folders section / Save a writable folder", "Writable folders section / Refused writable folder"; add the heading to "Settings areas / Open the project settings". Record with `task e2e:journeys:record -- --workers 1 <file>`, run `bun fmt --no-script .e2e/cache`, then `task e2e:journeys:replay`. Without model credentials, stop and ask the owner to record.
- [ ] **Step 6:** Run `bun test packages/projects tests/web` and `task lint`. Commit `feat(project-settings): add writable folders for reviewers`.

---

## Task 4: Verdict unclear and outdated results — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** Task 3 (added: both change `tests/web/composition/loop-adapters.test.ts`)

**Files:**
- Modify: `packages/reviews/src/{domain/finding,store/rows,server/findings,server/reviews-service}.ts`
- Test: `packages/reviews/tests/server/{findings,reads}.test.ts`, `packages/reviews/tests/testing/repository-contract.ts`
- Modify: `packages/fix-loop/src/domain/{facts,verification,review-dispatch}.ts`, `packages/fix-loop/src/store/rows.ts`, `packages/fix-loop/src/server/{ports,message-text,review-end,review-steps,dispatch-verifier}.ts`, `apps/web/src/lib/server/composition/loop-git.ts`
- Test: `packages/fix-loop/tests/server/{review-steps,message-text,dispatch-verifier}.test.ts`, `packages/fix-loop/tests/fakes/ports.ts`, `packages/fix-loop/tests/store/fix-loop-repository.test.ts`, `tests/web/composition/loop-adapters.test.ts`

- [ ] **Step 1:** `findings.test.ts` › "Finding that could not be checked": submit `unclear` with reason `the build may not write to gen/` → accepted, stored, no disposition; `reads.test.ts`: `disputed` is false, and a refuted finding whose latest verdict is `unclear` is not disputed. The repository contract round-trips `unclear`. Fail, implement, pass.
- [ ] **Step 2:** `review-steps.test.ts`:
  - "Finding could not be checked": the main session gets `Verification is done: f-1 unclear.` and the dispatch has ended.
  - "Change moved during the review": the fake head moves after the dispatch → `Review round 1 is completed with 2 findings. The change moved on meanwhile, so this result is outdated: review again once its findings are closed.`
  - "Change moved during a verification" → `Verification is done: f-1 confirmed. The change moved on meanwhile, so these verdicts are outdated: verify again.`
  - The head did not move → today's texts. A stored verifier dispatch without `headSha` → never outdated.
- [ ] **Step 3:** Implement: `dispatchVerifier` stores `headSha` from `rt.git.head`; `endCompleted` and the `verified` end compare the heads; on the path of `cancelDispatch` a head that cannot be read counts as not moved, elsewhere the step is retried like others. Add a test for a round completed while its dispatch is cancelled. Pass.
- [ ] **Step 4:** Run `bun test packages/reviews packages/fix-loop tests/web/composition` and `task lint`. Commit `feat(fix-loop): report unchecked findings and outdated reviews`.

---

## Task 5: Role texts — implements 5

**Covers:** 5.1
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: `packages/prompts/src/role/roles.ts`, `packages/prompts/src/core-skills/{reviewing,verifying}.ts`, `packages/prompts/src/version.ts`, `packages/fix-loop/src/server/task-text.ts`
- Test: `packages/prompts/tests/role/render-role-prompt.test.ts`, `packages/prompts/tests/{fingerprint,task/render-task-packet,phase/render-phase-entry}.test.ts`, the core skill tests in `packages/prompts/tests/`, `packages/fix-loop/tests/server/{task-text,dispatch-reviewer}.test.ts`

- [ ] **Step 1:** Change "Read-only roles know what is locked" to the spec's strings and expect no `disposable copy` in any prompt. `task-text.test.ts`: the reviewer's task holds the `Checkout` fact below and not `Check out`; `dispatch-reviewer.test.ts` › "Task names the shared worktree": the opened `cwd` is the change worktree. "Verifier skill does not refute what it could not check": `livespec-verifying` names `confirmed`, `refuted` and `unclear` and no longer holds `Doubt is not a verdict`. Fail.
- [ ] **Step 2:** Exact texts:
  - Role section, shared by both roles: `You work in the change's own worktree, which other sessions use too. Source files are locked by a sandbox; build folders and \`$TMPDIR\` are writable. A refused write comes from the sandbox and is not a defect. When it kept you from checking something, say that it was not checked.` The verifier's adds: `Use the verdict \`unclear\` for that, never \`refuted\`.`
  - `Checkout` fact: `You work in the change's worktree. It is locked and may move past the reviewed commit, so read the range with git (\`git diff\`, \`git show\`).`
  - Goal of the verifier's task: `Confirm or refute each finding with evidence, or mark it unclear when it could not be checked.`
  - `verifying.ts`: the description says `confirms, refutes or marks as unclear`, and the `submit_verdict` line `one verdict for the finding, \`confirmed\`, \`refuted\` or \`unclear\`, with the reason`; Method 4 refutes only when the claim is contradicted by the code or the spec, is out of scope, or a check that really ran did not show it; the "Doubt is not a verdict" rule becomes `- When you could not run the check and cannot decide from the code, answer \`unclear\` and say what stopped you. Never refute for that reason.`
  - `reviewing.ts`: add the rule `- A check the sandbox kept you from running is not evidence. Name it in the summary as not checked.`
- [ ] **Step 3:** Set `PROMPT_SET_VERSION` to 4, record the new fingerprint, keep the older ones. Run `bun test packages/prompts packages/fix-loop` and `task lint`. Commit `feat(role-prompts): describe the locked worktree to reviewers`.

---

## Task 6: Work in the worktree instead of a copy — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2, Task 3

**Files:**
- Modify: `packages/session-pool/src/scratch/session-scratch.ts`, `packages/session-pool/src/server/{read-only,launch,recovery,live-sessions}.ts`
- Delete: `packages/session-pool/src/scratch/own-copy.ts`, `packages/session-pool/tests/scratch/own-copy.test.ts`, `packages/repo-git/src/checkout-copy/`, `packages/repo-git/tests/checkout-copy.test.ts`, `tests/web/composition/scratch-copy.test.ts`
- Modify: `packages/repo-git/src/index.ts`, `apps/web/src/lib/server/composition/{session-scratch-adapters,wire-sessions}.ts`
- Test: `packages/session-pool/tests/scratch/session-scratch.test.ts`, `packages/session-pool/tests/server/{assemble,launch,recovery,activity-detail}.test.ts`, `packages/session-pool/tests/fakes/session-scratch.ts`, `tests/web/composition/{sessions,session-scratch-adapters}.test.ts`, `tests/os/sandbox.os.ts` (drop "Copy is writable and separate")

**Interfaces:**
- Consumes: `existingPaths`, `existingOwnFiles`, `SessionConfinement.writableFiles`, `BuildFolders`, `toolchainCaches`, `ProjectSettings.writableFolders`, `SessionConfinement.writablePaths`.

- [ ] **Step 1:** `session-scratch.test.ts`: a `reviewer` and a `verifier` get `cwd` equal to the checkout and `writablePaths` and `writableFiles` from `openFolders`; "Scout cannot write to build folders": both are `[]` and `openFolders` is not called; `reopen` of a reviewer without a scratch folder makes a new one and asks `openFolders` again; a reviewer whose checkout is gone is not resumed; an `openFolders` that rejects fails with `scratch-failed` and leaves no folder; its warnings are in the place. Drop the copy tests. Fail.
- [ ] **Step 2:** Rewrite `session-scratch.ts`: one `reuse` path for all roles, no `COPY_ROLES`, no copy step; delete `own-copy.ts`. Pass.
- [ ] **Step 3:** Pool tests: "Reviewer works in the worktree" in `assemble.test.ts`; in `launch.test.ts` a place with warning `writable folders not opened: src (not-ignored), gen (link)` gives exactly one `warning` row and an `idle` session, and the same on resume. The three "during the copy" tests become "while the place is prepared" and keep their assertions. Implement in `launch.ts` and `recovery.ts` with `appendUpdate`. Pass.
- [ ] **Step 4:** Composition test in `sessions.test.ts` with a real worktree: a reviewer session whose project has `writableFolders: ["gen"]` and a tracked `.gitignore` with `target/` and `gen/` gets a confinement with both folders and the caches that exist, and the worktree's `git status` is unchanged. Implement `openFolders` in `session-scratch-adapters.ts`: setting from `ProjectService.get`, one warning in that format for all refused folders, folders from `createBuildFolders`, caches from `toolchainCaches` through `existingPaths` and `existingOwnFiles`; a project that cannot be read rejects.
- [ ] **Step 5:** Delete the checkout copy and its exports. `rg -n "checkout-copy|CheckoutCopier|copyCheckout|own-copy|working copy" packages apps tests --glob '!packages/packs/bundled/**'` finds nothing but the README, which Task 7 changes. Run `bun test`, `task test:os` and `task lint`. Commit `feat(session-pool): let reviewers work in the change's worktree`.

---

## Task 7: Real sandbox tests and documentation — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5
**Difficulty:** Hard
**Blocked by:** Task 5, Task 6

**Files:**
- Modify: `tests/os/sandbox.os.ts`, `Taskfile.yml`
- Create: `tests/os/support/outliving-writer.ts`, `.github/actions/setup-nono/action.yml`
- Modify: `.github/workflows/ci.yml`, `scripts/macos-paths.sh`, `tests/repo/{ci,scripts}.test.ts`
- Modify: `packages/session-pool/tests/acp/smoke/{agents.smoke.test,support,support.test}.ts`
- Modify: `packages/session-pool/README.md`, `README.md`

- [ ] **Step 1:** Keep the space and the `é` in the fixture names. New tests in `sandbox.os.ts`: "Home folder is not writable", "Unlisted home folder is not readable", "File modes on macOS", "Writable file that became a link", replacing an opened state folder by a link (refused). The Linux test "a process that left the group ends with its session" becomes "a process that left the group writes to its opened folders only", because nono has no process namespace. Also: "Reviewer builds in the worktree", "Installed programs stay locked" (a fake home holding `.cargo/registry` and `.cargo/bin`), "Build folder cannot be replaced by a link" (remove, rename), on Linux that modes and times can be changed (this pins the accepted limit), `ps` on macOS, "Shell write is refused" with content checks.
- [ ] **Step 2:** "Outliving process swaps folders during a resume", macOS: a sandboxed writer outside the agent's process group loops over the scratch folder, `tmp` and `target`: it replaces each entry it may by a link to an outside folder and puts `x` files in. The writer uses no timer, because rule R1 of `tests/repo/test-determinism.test.ts` covers support files. While it runs, call `reopen` of the real `SessionScratch` and `createBuildFolders().open` 200 times. The outside folder's listing, contents and modes and the checkout's tracked files are unchanged. Then remove the scratch folder while the writer still runs and check the same.
- [ ] **Step 3:** Run `task test:os`. Pass.
- [ ] **Step 4:** `ci.test.ts`: `test-macos` uses `./.github/actions/setup-nono` before `task test:macos`; the action pins `0.84.0` and the SHA-256 of Global Constraints. Write the action (`curl -fsSL` of the release asset, `shasum -a 256 -c`, unpack to `$RUNNER_TEMP`, add to `$GITHUB_PATH`). Add `packages/projects/` to neither filter; `packages/repo-git/` and `.github/` already cover the rest.
- [ ] **Step 5:** Smoke tests: the project gets a tracked `.gitignore` with `target/` and an opened `target`; the prompt writes `smoke.txt`, `target/out.txt` and `$TMPDIR/ran.txt`. Run `task test:smoke` for `PI` (repository build of `pi-acp`), `OPENCODE` and `CLAUDE`, and for `PIG` when a provider works. Record command, agent version and result for `verify.md`; name what was not run.
- [ ] **Step 6:** Linux: run `tests/os/sandbox.os.ts` in `oven/bun:1.5.0` with git, a Rust toolchain and the `aarch64-unknown-linux-gnu` release of `nono` 0.84.0, once in default Docker and as an ordinary user. Add one build: `cargo test -p pi-acp --no-run` with the source locked and `target/` open.
- [ ] **Step 7:** README of the package: replace "Read-only sandbox", "Linux" and "Known limits" with what design.md says (install line `brew install nono` with the supported version, writable folders table, the project setting, the Linux limit with a link to nono #914, shared build folders and caches with programs and links left in them, ignored data folders, a `~/.claude.json` that is a link (it is not opened, so `claude` may not start), rollback note). Root `README.md`: `nono` for macOS and Linux instead of `bwrap`.
- [ ] **Step 8:** Run `task check` and `task test:os`. Commit `test(session-pool): prove the nono sandbox and document it`.

---

## Scenario → test

**session-sandbox**
- Shell write is refused; Child processes are covered; Reading and other writes work; Home folder is not writable; Unlisted home folder is not readable; File modes on macOS → `tests/os/sandbox.os.ts` (Task 7)
- Resumed session is sandboxed; Writing roles are not sandboxed → `acp/adapter.test.ts` (Task 1)
- Every checkout is locked; Data directory is locked; Renaming a parent does not open the lock; Root given through a symbolic link → `tests/os/sandbox.os.ts` (Task 7)
- Project under an earlier root → `tests/web/composition/sessions.test.ts` (existing); Checkout outside the roots → `scratch/session-scratch.test.ts` (existing)
- Host without nono; Untested version; Sandbox that does not lock; Fixed host is noticed; Unsupported platform → `sandbox/check.test.ts` (Task 1)
- Resume without a working sandbox → `server/recovery.test.ts` (Task 1)
- Temporary files go to the scratch folder → `acp/adapter.test.ts` and `tests/os/sandbox.os.ts`; Session from before the upgrade; Removed at the end; Read-only files are removed; Links are not followed → `scratch/` and `server/lifecycle.test.ts` (existing); Another session's scratch is locked → `tests/os/sandbox.os.ts`
- Reviewer builds in the worktree; Installed programs stay locked; Build folder cannot be replaced by a link → `tests/os/sandbox.os.ts` (Task 7)
- Scout cannot write to build folders → `scratch/session-scratch.test.ts` (Task 6)
- Writable file that became a link → `sandbox/existing-paths.test.ts` (Task 1) and `tests/os/sandbox.os.ts` (Task 7)
- Data directory below the temporary folder → `sandbox/check.test.ts` (Task 1)
- Keychain only where it is needed → `domain/sandbox-access.test.ts` and `sandbox/profile.test.ts` (Task 1)
- Ignored folders are opened; Missing folder is created; Names that may be files are not created; Folder that would stay locked is not created; Folder with ignored files only; Folder inside a refused one; Git cannot list the folders; Setting cannot open the hooks folder; Folder with a tracked file stays locked; Linked build folder stays locked → `repo-git/tests/build-folders/build-folders.test.ts` (Task 2)
- Setting opens a folder the rule leaves out → the same file (Task 2) and `server/launch.test.ts` for the warning (Task 6)
- Projects root below the temporary folder → `server/launch.test.ts` and `sandbox/confinement.test.ts` (Task 1)
- State folder linked into a project → `sandbox/sandbox.test.ts`, `server/launch.test.ts` and `tests/os/sandbox.os.ts` (Task 1); Inherited sandbox variable → `sandbox/environment.test.ts` (Task 1) and `tests/os/sandbox.os.ts` (Task 7)
- Folder that became a link before the start → `tests/os/sandbox.os.ts` and `sandbox/profile.test.ts` (final fix wave)
- Outliving process swaps folders during a resume → `tests/os/sandbox.os.ts` (Task 7)

**session-pool**
- Session decision: Host without a sandbox keeps a reviewer pending → `server/launch.test.ts` (Task 1); its other scenarios are unchanged and keep their tests in `server/launch.test.ts`
- Session request assembly: Reviewer works in the worktree → `server/assemble.test.ts` (Task 6); its other scenarios are unchanged and keep their tests in `server/assemble.test.ts` and `server/origin.test.ts`
- pi reviewer excludes write tools; pig reviewer excludes write tools → existing adapter tests; Reviewer writes through the shell → `tests/os/sandbox.os.ts`
- Smoke test without the agent; PiG smoke test without PiG; Smoke reviewer cannot write through the shell → `acp/smoke/` (Task 7)

**domain-contracts**
- Confinement is recorded → `contracts/tests/ports/agent-session/fake.test.ts` (Task 1); the other scenarios are unchanged and keep their tests

**project-settings**
- Defaults match the workflow settings table; Tier down can be turned on; Non-boolean tier down is refused; Folders are saved; Unsafe folders are refused; Settings from before the field → `projects/tests/domain/*.test.ts` and `projects/tests/store/repositories.test.ts` (Task 3)

- The package cannot reach sessions; Only the event leaves the change → existing tests

**skill-library**
- Its modified requirement changes a reason only; its scenarios keep their tests in `packages/skills/tests/server/`

**ui-settings-library**
- Open the app settings; Open the project settings → `settings-areas.journey.ts` (Task 3); Unknown project settings → existing test
- Save a writable folder; Refused writable folder → `settings-writable-folders.journey.ts` (Task 3)

**review-findings**
- Finding that could not be checked → `reviews/tests/server/{findings,reads}.test.ts` (Task 4); Refuted finding stays open; Verdicts in one batch; Later verdict replaces the earlier one; Rebuttal is evidence only → existing tests there

**fix-loop**
- Task names the shared worktree → `dispatch-reviewer.test.ts` (Task 5); First review range; Re-review is scoped and fresh; Cancelled round is not the base; Review of an earlier phase is not the base → existing tests there
- Finding could not be checked; Change moved during the review; Change moved during a verification → `review-steps.test.ts` (Task 4); Review completed; Reviewer dies; Verdicts given; Finding closed before its verdict; Reviewer goes silent → existing tests there

**role-prompts**
- Rendered texts carry the version; A text change without a version bump fails → `prompts/tests/` (Task 5); Every role renders; Prompt names no session detail → existing; Read-only roles know what is locked → `render-role-prompt.test.ts` (Task 5); Verifier skill does not refute what it could not check → core skill tests (Task 5); Core skills pass the skill format; Every role has a core skill and the other scenarios of that requirement → existing

**ci-pipeline**
- Workflow shape → `tests/repo/ci.test.ts` (Task 7); Unrelated change skips the macOS job; Sandbox change runs the macOS job → `tests/repo/scripts.test.ts` (existing)
