# session-sandbox Specification

## Purpose

Defines how livespec keeps agents of read-only roles from changing project files: the `nono` sandbox and the paths it locks, the folders that stay writable (build folders, caches, agent state and temporary folders), the check that a supported `nono` works on the host, and the scratch folder of each session with its removal and sweep.

## Requirements

### Requirement: Sandboxed read-only sessions
The agent process of every session with role `shaping`, `scout`, `reviewer` or `verifier` SHALL run in an operating system sandbox, on creation and on resume, so that neither it nor any process it starts can create, delete, move or rename a file, or change its content, anywhere except in the folders and files of "Writable folders". The sandbox SHALL be `nono` on macOS and Linux, without its snapshot and rollback feature. The locked paths MUST stay readable; elsewhere in the home folder only what the agent, the toolchains and git need SHALL be readable. On macOS `/bin/ps`, which writes no files, SHALL be the only program allowed to run outside it, and file modes and times MUST be refused like content; on Linux they are not covered. Sessions of other roles SHALL run without it.

#### Scenario: Shell write is refused
- **WHEN** a sandboxed command runs `printf hi > <checkout>/smoke.txt`, and others delete a file of the checkout, rename it, write to it through a symbolic link, or make a hard link to it and write through that
- **THEN** each fails and the checkout is unchanged

#### Scenario: Child processes are covered
- **WHEN** a sandboxed shell starts another program that writes into the checkout
- **THEN** the write fails

#### Scenario: Reading and other writes work
- **WHEN** a sandboxed command reads a file and runs `git status` in the checkout, and writes a file in the system's temporary folder
- **THEN** all succeed

#### Scenario: Home folder is not writable
- **WHEN** a sandboxed command writes a file directly in the user's home folder
- **THEN** the write fails

#### Scenario: Unlisted home folder is not readable
- **WHEN** a sandboxed command reads `~/.ssh/config` and a file in a home folder that nothing needs
- **THEN** both reads fail

#### Scenario: File modes on macOS
- **WHEN** on macOS a sandboxed command runs `chmod` and `touch` on a tracked file
- **THEN** both fail and the file is unchanged

#### Scenario: Resumed session is sandboxed
- **WHEN** a `scout` session is resumed
- **THEN** its agent is started through the sandbox with the session's locked paths and writable folders and files

#### Scenario: Writing roles are not sandboxed
- **WHEN** an `implementer` session is created
- **THEN** its agent is started with the agent row's own command and arguments

### Requirement: No unconfined read-only session
The adapter MUST refuse to create or resume a session of a read-only role that comes without its locked paths and scratch folder. The result SHALL be an error with code `unavailable`, and no process SHALL be started.

#### Scenario: Missing confinement is refused
- **WHEN** the adapter is asked to create or resume a `reviewer` session without locked paths and scratch folder
- **THEN** the result is an error with code `unavailable` and no process is started

### Requirement: Locked paths
The locked paths SHALL be the configured projects root, the projects root of every stored project, and the livespec data directory, each resolved to its real location when the agent process is started; a path that does not exist SHALL be left out. Of these, only the session's own scratch folder and, for `reviewer` and `verifier`, the build folders of its checkout SHALL be writable. Renaming, moving or removing a locked path, any folder above it, the scratch folder itself or an opened build folder itself MUST be refused. A session whose checkout lies outside every projects root MUST NOT start.

#### Scenario: Every checkout is locked
- **WHEN** a sandboxed command writes to its own worktree, to another unit's worktree, to the main clone, to the clone's `.git` and to a clone of another project
- **THEN** every write fails

#### Scenario: Data directory is locked
- **WHEN** a sandboxed command writes to `<data dir>/livespec.db`
- **THEN** the write fails

#### Scenario: Renaming a parent does not open the lock
- **WHEN** a sandboxed command renames a folder above the projects root
- **THEN** the rename fails

#### Scenario: Root given through a symbolic link
- **WHEN** the configured projects root is a symbolic link and a sandboxed command writes to a checkout through its real path
- **THEN** the write fails

#### Scenario: Project under an earlier root
- **WHEN** a project was added under `/old`, the projects root was then changed to `/new`, and a scout session is launched
- **THEN** its locked paths hold both `/old` and `/new`

#### Scenario: Checkout outside the roots
- **WHEN** a scout session is launched whose checkout is under no projects root
- **THEN** the launch fails and no process is started

### Requirement: Moved roots
The real location of each projects root and of the data directory SHALL be remembered from the first time it is found until the daemon stops. When one later leads elsewhere or is gone, launching or resuming a read-only session SHALL fail with a message that asks for a restart, and MUST NOT start a process. Scratch folders under a moved root SHALL be left in place and logged. A root found for the first time later SHALL be added.

#### Scenario: Root link redirected
- **WHEN** the projects root is a symbolic link, a scout session was launched, the link is then pointed at another folder, and a second scout session is launched
- **THEN** the second launch fails with a message that asks for a restart, and no process is started

#### Scenario: Root that is gone
- **WHEN** a projects root was found once and its folder is then removed
- **THEN** read-only sessions fail to launch until the daemon is restarted

#### Scenario: Root added later
- **WHEN** a project under a new root is added after a scout session was launched, and another scout session is launched
- **THEN** the launch succeeds and its locked paths hold the new root too

### Requirement: Scratch folder
Each read-only session SHALL have its own scratch folder at `<projects root of its checkout>/.livespec/<installation>/<session id>/`, where the root is the deepest projects root that holds the checkout and `<installation>` is derived from the data directory, and its agent SHALL get `TMPDIR`, `TMP` and `TEMP` naming a folder inside it. A folder that cannot be made SHALL fail the launch. A resumed session whose folder is missing SHALL get a new one, and one whose checkout is missing SHALL fail.

#### Scenario: Temporary files go to the scratch folder
- **WHEN** a scout session's agent is started
- **THEN** its `TMPDIR`, `TMP` and `TEMP` name the same existing folder inside the session's scratch folder, and a sandboxed write there succeeds

#### Scenario: Session from before the upgrade
- **WHEN** an idle scout session without a scratch folder is recovered
- **THEN** a scratch folder is made and the session is resumed

#### Scenario: Another session's scratch is locked
- **WHEN** a sandboxed command writes to the scratch folder of another session
- **THEN** the write fails

### Requirement: Scratch removal
The scratch folder SHALL be removed after its session ends for any reason, read-only files included, unless its root has moved, without delaying the end of the session. Removal MUST NOT follow symbolic links: nothing outside the scratch folder may be deleted or have its mode changed, except that on Linux a process that outlived the session can lead the mode change to another file of the user. A removal that fails SHALL be logged and MUST NOT change the session's outcome. Disposing the pool SHALL wait for removals in progress.

#### Scenario: Removed at the end
- **WHEN** a scout session is stopped, or its agent exits, or its launch fails after the folder was made
- **THEN** its scratch folder no longer exists once the pool has been disposed

#### Scenario: Read-only files are removed
- **WHEN** a session ends whose scratch folder holds a folder with mode `0555` and a file in it
- **THEN** the scratch folder is removed

#### Scenario: Links are not followed
- **WHEN** a scratch folder holding a symbolic link to an outside folder with mode `0555` is removed
- **THEN** the outside folder still has its files and mode `0555`

### Requirement: Scratch sweep at start
When the pool recovers its sessions after a daemon start, it SHALL remove, under every projects root it locks, each scratch folder of this installation whose session is unknown, `closed` or `failed` when the folder is examined. The folder of a session found `starting` from the previous run is removed when that session is failed. A session launched since this daemon start is not a leftover: recovery MUST NOT fail, reopen or resume it. The sweep MUST NOT remove a folder of another installation or anything outside `.livespec/<installation>/`, and a failure MUST NOT keep sessions from being resumed.

#### Scenario: Leftover of a crash
- **WHEN** the daemon starts with scratch folders of an `idle` session, of a `closed` session and of an unknown session id
- **THEN** only the folder of the `idle` session remains

#### Scenario: Launch during the start
- **WHEN** a session is opened before the daemon's origin is set, and is `starting` when the pool lists the sessions to recover
- **THEN** it ends `idle` with its scratch folder kept, no successor is opened and its agent session is created once

#### Scenario: Two daemons share a projects root
- **WHEN** a daemon with another data directory starts on the same projects root
- **THEN** the scratch folders of the first daemon remain

### Requirement: Writable folders
A read-only session SHALL be able to write in its scratch folder, in `/tmp` and on macOS the system's temporary folders below `/var/folders`, in the device files programs need, and in the state folders and files of its agent: `~/.pi` or `~/.pig` and `~/.cache/pi` for `pi` and `pig`; the `opencode` folders below `~/.config`, `~/.local/share`, `~/.local/state` and `~/.cache` for `opencode`; `~/.claude`, `~/.claude.json` and `~/.npm` for `claude`. A `reviewer` or `verifier` session SHALL also be able to write in the build folders of its checkout and in the download caches of the supported toolchains (cargo, Go, bun, npm, pnpm, uv, pip) with the lock files these caches need. A writable file that is a symbolic link MUST NOT be opened, and the scratch folder and every opened build, state, cache and keychain folder itself MUST NOT be removed, renamed or replaced from inside the sandbox. The program folders `~/.cargo/bin`, `~/.rustup`, `~/go/bin` and `~/.bun/bin` MUST stay locked; programs kept inside an opened state folder or cache are not covered. The macOS keychain SHALL be reachable only for the `claude` profile, and for `pi` and `pig` with a model whose id starts with `claude-code/`, which also get `~/.claude` and `~/.claude.json`. The folders SHALL be decided when the agent process is started.

#### Scenario: Reviewer builds in the worktree
- **WHEN** a sandboxed command of a reviewer whose checkout has the ignored folder `target` writes `target/o`, and another writes `src/new.rs`
- **THEN** the first succeeds, the second fails, and `git status` of the checkout is unchanged

#### Scenario: Scout cannot write to build folders
- **WHEN** a scout session is launched for the same checkout
- **THEN** its confinement names no writable folder besides its scratch folder, and no writable file

#### Scenario: Installed programs stay locked
- **WHEN** a sandboxed command of a reviewer writes into `~/.cargo/registry` and into `~/.cargo/bin`
- **THEN** the first succeeds and the second fails

#### Scenario: Build folder cannot be replaced by a link
- **WHEN** a sandboxed command removes or renames the opened folder `target` to put a symbolic link in its place
- **THEN** it fails and `target` is still a folder

#### Scenario: Writable file that became a link
- **WHEN** `~/.claude.json` is a symbolic link when a `claude` scout is started
- **THEN** neither the link nor its target is writable for the session

#### Scenario: Keychain only where it is needed
- **WHEN** sandbox profiles are made on macOS for `claude`, for `pi` with model `claude-code/claude-haiku-4-5`, for `pi` with model `openai/gpt-6` and for `opencode`
- **THEN** only the first two open the keychain folder

### Requirement: Build folders
The build folders of a checkout SHALL be: the folders git ignores in it; the missing folders that a tracked `.gitignore` names plainly and that may be opened, which SHALL be created first; and the folders of the project setting `writableFolders`, created when missing. A pattern names a folder plainly when it is a path below the folder of its `.gitignore`, has no wildcard and no negation and ends in `/`, or is `target`, `dist`, `build`, `out` or `coverage`. It names one path, relative to the folder of its `.gitignore`; no folder is created deeper where the pattern would match too. `.dockerignore` MUST NOT be read.

A folder MUST NOT be opened when it is not ignored by git, holds a tracked file, is or is reached through a symbolic link, lies outside the checkout or in `.git`, holds a git repository, or is, holds or lies in the hooks folder of the clone. A folder that the project setting does not name MUST NOT be opened either when a segment of its path is `node_modules`, `.venv`, `venv` or `vendor`, or when a segment starts with a dot and is not a known build folder. A folder inside one that is refused because it holds a git repository, touches the hooks folder or could not be checked MUST NOT be opened either. Single ignored files MUST stay locked. Folders of the project setting that are not opened, and folders found by the rule that stay closed because they hold a git repository or could not be checked, SHALL be named with their reasons in one `warning` activity row per start of the agent; other found folders and the hooks folder stay closed without a warning, and the session SHALL start without them. When git cannot list the folders of a checkout, no folder of it SHALL be opened, the session SHALL start, and every folder of the project setting SHALL be named in the warning.

#### Scenario: Ignored folders are opened
- **WHEN** a checkout ignores `target/`, `.svelte-kit/`, `node_modules/`, `.env` and `.husky/_/`, all of them present
- **THEN** its build folders are `target` and `.svelte-kit`

#### Scenario: Missing folder is created
- **WHEN** the tracked `.gitignore` files name `target/` at the top and `/dist` in `apps/web`, and neither folder exists
- **THEN** `target` and `apps/web/dist` are created and opened, and `git status` is unchanged

#### Scenario: Names that may be files are not created
- **WHEN** the `.gitignore` holds `notes`, `*.log/` and `!keep/`, and none of them exists
- **THEN** nothing is created

#### Scenario: Folder that would stay locked is not created
- **WHEN** the `.gitignore` holds `node_modules/` and `.husky/`, and neither exists
- **THEN** neither is created

#### Scenario: Folder with ignored files only
- **WHEN** the `.gitignore` holds `*.log` and `logs/` holds only `a.log`
- **THEN** `logs` is not opened, because a new source file there would not be ignored

#### Scenario: Git cannot list the folders
- **WHEN** git fails while the build folders of a checkout are searched, and the project setting names `gen`
- **THEN** no folder of the checkout is opened, one warning names `gen`, and the session starts

#### Scenario: Folder inside a refused one
- **WHEN** `target` is ignored and holds `other/.git`, and the project setting names `target/sub`
- **THEN** neither `target` nor `target/sub` is opened, and the warning names both

#### Scenario: Setting cannot open the hooks folder
- **WHEN** the project setting names `.husky/_`, which git ignores and the clone uses as its hooks folder
- **THEN** it is not opened and the warning names it

#### Scenario: Folder with a tracked file stays locked
- **WHEN** `build/` is ignored and `build/keep.txt` is tracked
- **THEN** `build` is not opened

#### Scenario: Linked build folder stays locked
- **WHEN** the ignored `target` is a symbolic link to a folder outside the checkout
- **THEN** it is not opened and nothing is created behind it

#### Scenario: Setting opens a folder the rule leaves out
- **WHEN** the project setting names `node_modules/.cache` and `src`, `node_modules/` is ignored and `src` holds tracked files
- **THEN** `node_modules/.cache` is created and opened, `src` is not, one warning names `src`, and the session starts

### Requirement: Projects in a temporary folder
A read-only session MUST NOT start or resume when a projects root or the data directory lies in a temporary folder the sandbox opens, and no process SHALL be started. For a projects root the session SHALL become `failed` with one `warning` activity row that names the reason. For the data directory the check of "Sandbox program check" SHALL fail with that reason.

#### Scenario: Projects root below the temporary folder
- **WHEN** a scout session is launched whose projects root is `/tmp/projects`
- **THEN** the session is `failed`, its warning says that the projects lie in a temporary folder, and no process is started

#### Scenario: Data directory below the temporary folder
- **WHEN** the sandbox is checked while the data directory is `/tmp/livespec`
- **THEN** the check fails with a reason that says the data directory lies in a temporary folder

### Requirement: Agent folders apart from locked paths
A read-only session MUST NOT start or resume when a state folder of its agent resolves to a place that equals, holds or lies in a locked path, when a state file or the keychain folder that is not itself a symbolic link does, or when a folder opened for its agent is or holds the home folder or is `~/.local`. The session SHALL become `failed` with one `warning` activity row that names the kind of folder and no path, and no process SHALL be started. A state file or keychain folder that is itself a symbolic link SHALL NOT be opened, and the session SHALL start without it. `NONO_*` variables of the daemon MUST NOT reach the sandbox program or the agent.

#### Scenario: State folder linked into a project
- **WHEN** `~/.claude` is a symbolic link to a folder below the projects root and a `claude` scout is launched
- **THEN** the session is `failed`, one warning names the state folder and no path, and no process is started

#### Scenario: Inherited sandbox variable
- **WHEN** the daemon environment holds `NONO_ALLOW` naming a checkout and a sandboxed command writes into that checkout
- **THEN** the write fails

### Requirement: Processes that outlive a session
Nothing the daemon does for a resumed read-only session SHALL be led to a file outside the scratch folder and the opened build folders by a process of that session that is still running. The mode change that "Scratch removal" allows on Linux is an exception. On Linux the guarantee does not cover a build folder that such a process replaces before the sandbox of a later session starts.

#### Scenario: Folder that became a link before the start
- **WHEN** on macOS an opened build folder is replaced by a symbolic link to a source folder after it was checked and before the sandbox starts, and a sandboxed command writes through it
- **THEN** the write fails and the source folder is unchanged

#### Scenario: Outliving process swaps folders during a resume
- **WHEN** on macOS a sandboxed process of a reviewer keeps replacing entries of the scratch and build folders by symbolic links to an outside folder while the session's place is reopened, repeatedly
- **THEN** the outside folder and the tracked files of the checkout are unchanged, whether or not the reopening succeeds

### Requirement: Sandbox program check
Before a read-only session is launched or resumed, the pool SHALL know that the sandbox works on this host: a check SHALL find `nono` on `PATH`, refuse a version livespec was not tested with, and run a command in the sandbox and pass only when its write to a locked folder failed and its write to a scratch folder succeeded. A passed check SHALL be kept until the daemon stops, and a failed one SHALL be repeated at the next attempt. A failure SHALL carry a reason that names what is missing. A resume that meets a failed check SHALL make the session `failed` with one `warning` activity row holding the reason, and SHALL keep its unread Inputs.

#### Scenario: Host without nono
- **WHEN** the check runs on macOS or Linux and `nono` is not on `PATH`
- **THEN** it fails with a reason naming `nono`

#### Scenario: Untested version
- **WHEN** the supported versions are `0.84.x` and `nono --version` answers `nono 0.85.0`
- **THEN** the check fails with a reason naming `0.85.0` and `0.84.x`, and no command is run in the sandbox

#### Scenario: Sandbox that does not lock
- **WHEN** the sandbox program runs the command but the write to the locked folder succeeds
- **THEN** the check fails

#### Scenario: Fixed host is noticed
- **WHEN** a check fails, the cause is fixed, and another launch is attempted
- **THEN** the check runs again and passes, and later launches do not run it again

#### Scenario: Resume without a working sandbox
- **WHEN** an idle scout session with an unread Input is recovered while the check fails with reason `nono is not installed`
- **THEN** no process is started, the session is `failed` with a warning holding that reason, and the Input is still unread

#### Scenario: Unsupported platform
- **WHEN** the check runs on a platform other than macOS and Linux
- **THEN** it fails with a reason naming the platform

### Requirement: Host paths that cannot be checked
While the paths a session may read or write are collected, only a path that is absent SHALL count as missing. When any of them cannot be checked for another reason, the sandbox check, launch or resume that needs it MUST fail, no agent process SHALL be started, and the failure SHALL be logged with its error code and without a path. The exceptions are the paths of "Host paths a session can start without" and the search for build folders, which "Build folders" governs.

#### Scenario: State folder that cannot be checked
- **WHEN** a `claude` scout is launched while the real location of `~/.claude` cannot be read for lack of permission
- **THEN** the launch fails, no process is started, and the log holds the code `EACCES` and no path

### Requirement: Host paths a session can start without
A folder of `PATH` and a configuration, ignore or attributes file of git that cannot be checked SHALL be left out, and the session SHALL start. When git's configuration files cannot be listed, the session SHALL start without them. Each case SHALL be logged as a warning without a path.

#### Scenario: PATH folder that cannot be checked
- **WHEN** a folder of `PATH` cannot be checked for lack of permission and a scout is launched
- **THEN** the session starts without that folder and one warning holds the code

#### Scenario: Git configuration cannot be listed
- **WHEN** git fails to list its configuration while a scout is launched
- **THEN** the session starts and one warning says that git's files are left out

#### Scenario: Git file that cannot be checked
- **WHEN** git's `core.excludesfile` names a file in a folder that cannot be entered and a scout is launched
- **THEN** the session starts without that file and one warning holds the code

### Requirement: Failures of the sandbox's own steps are logged
When the sandbox check fails because of an unexpected error, the error SHALL be logged by name and code next to the reason the check gives. A probe folder or profile file that cannot be removed, and an agent process whose end cannot be observed, SHALL be logged as a warning. These logs MUST NOT hold a path or an error message. None of them SHALL change the verdict of the check or the outcome of the session.

#### Scenario: Unexpected error in the check
- **WHEN** the check cannot make its probe folder
- **THEN** it fails with the reason `the sandbox did not start`, and one warning holds the error code

#### Scenario: Probe folder stays behind
- **WHEN** the check passes and its probe folder cannot be removed
- **THEN** the check still passes and one warning is logged

#### Scenario: Process end cannot be observed
- **WHEN** waiting for the end of a confined agent process fails
- **THEN** its profile file is removed and one warning is logged
