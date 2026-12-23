# session-sandbox Specification

## Purpose

Defines how livespec keeps agents of read-only roles from changing project files: the operating system sandbox and the paths it locks, the check that it works on the host, the scratch folder of each session with its removal and sweep, and the disposable working copy of reviewers and verifiers.

## Requirements

### Requirement: Sandboxed read-only sessions
The agent process of every session with role `shaping`, `scout`, `reviewer` or `verifier` SHALL run in an operating system sandbox, on creation and on resume, so that neither it nor any process it starts can create, change, delete, move or rename a file under a locked path, except in the session's own scratch folder. The sandbox SHALL be `sandbox-exec` on macOS and `bwrap` with every capability dropped on Linux. Reading and writing elsewhere MUST NOT be limited by it. On macOS `/bin/ps`, which writes no files, SHALL be the only program allowed to run outside it. Sessions of other roles SHALL run without it.

#### Scenario: Shell write is refused
- **WHEN** a sandboxed command runs `printf hi > <checkout>/smoke.txt`, and others delete a file of the checkout, rename it, write to it through a symbolic link, or make a hard link to it and write through that
- **THEN** each fails and the checkout is unchanged

#### Scenario: Child processes are covered
- **WHEN** a sandboxed shell starts another program that writes into the checkout
- **THEN** the write fails

#### Scenario: Reading and other writes work
- **WHEN** a sandboxed command reads a file and runs `git status` in the checkout, and writes a file in a folder that is not locked
- **THEN** all succeed

#### Scenario: Resumed session is sandboxed
- **WHEN** a `scout` session is resumed
- **THEN** its agent is started through the sandbox with the session's locked paths

#### Scenario: Writing roles are not sandboxed
- **WHEN** an `implementer` session is created
- **THEN** its agent is started with the agent row's own command and arguments

### Requirement: No unconfined read-only session
The adapter MUST refuse to create or resume a session of a read-only role that comes without its locked paths and scratch folder. The result SHALL be an error with code `unavailable`, and no process SHALL be started.

#### Scenario: Missing confinement is refused
- **WHEN** the adapter is asked to create or resume a `reviewer` session without locked paths and scratch folder
- **THEN** the result is an error with code `unavailable` and no process is started

### Requirement: Locked paths
The locked paths SHALL be the configured projects root, the projects root of every stored project, and the livespec data directory, each resolved to its real location when the agent process is started; a path that does not exist SHALL be left out. Of these, only the session's own scratch folder SHALL be writable. Renaming or moving a locked path, any folder above it, or the scratch folder itself MUST be refused. A session whose checkout lies outside every projects root MUST NOT start.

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

### Requirement: Sandbox check
Before a read-only session is launched or resumed, the pool SHALL know that the sandbox works on this host: a check SHALL run a command in the sandbox and pass only when its write to a locked folder failed and its write to a scratch folder succeeded. A passed check SHALL be kept until the daemon stops, and a failed one SHALL be repeated at the next attempt. A failure SHALL carry a reason that names what is missing. A resume that meets a failed check SHALL make the session `failed` with one `warning` activity row holding the reason, and SHALL keep its unread Inputs.

#### Scenario: Linux without bwrap
- **WHEN** the check runs on Linux and `bwrap` is not on `PATH`
- **THEN** it fails with a reason naming `bwrap`

#### Scenario: Sandbox that does not lock
- **WHEN** the sandbox program runs the command but the write to the locked folder succeeds
- **THEN** the check fails

#### Scenario: Fixed host is noticed
- **WHEN** a check fails, the cause is fixed, and another launch is attempted
- **THEN** the check runs again and passes, and later launches do not run it again

#### Scenario: Resume without a working sandbox
- **WHEN** an idle scout session with an unread Input is recovered while the check fails with reason `bwrap is not installed`
- **THEN** no process is started, the session is `failed` with a warning holding that reason, and the Input is still unread

#### Scenario: Unsupported platform
- **WHEN** the check runs on a platform other than macOS and Linux
- **THEN** it fails with a reason naming the platform

### Requirement: Scratch folder
Each read-only session SHALL have its own scratch folder at `<projects root of its checkout>/.livespec/<installation>/<session id>/`, where the root is the deepest projects root that holds the checkout and `<installation>` is derived from the data directory, and its agent SHALL get `TMPDIR`, `TMP` and `TEMP` naming a folder inside it. A folder that cannot be made SHALL fail the launch. A resumed `shaping` or `scout` session whose folder is missing SHALL get a new one.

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
The scratch folder SHALL be removed after its session ends for any reason, read-only files included, unless its root has moved, without delaying the end of the session. Removal MUST NOT follow symbolic links: nothing outside the scratch folder may be deleted or have its mode changed. A removal that fails SHALL be logged and MUST NOT change the session's outcome. Disposing the pool SHALL wait for removals in progress.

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

### Requirement: Working copy
A `reviewer` or `verifier` session SHALL work in a copy of its checkout inside its scratch folder, made once when it is launched. The copy SHALL hold the checkout's files, including untracked and ignored ones, except `.git` and `.worktrees`, and SHALL have its own git state with the same refs, the same `HEAD`, the same staged and unstaged changes and the same local excludes. It SHALL keep the clone's `origin` URL and the upstream of its branch, and an ordinary `git push` from it MUST fail without contacting the remote. Submodule git data and other repository-local git settings are not copied. `shaping` and `scout` sessions SHALL work in the real checkout.

#### Scenario: Copy shows the same state
- **WHEN** a change worktree with one commit, one staged, one unstaged, one untracked and one ignored file is copied
- **THEN** `git status` and `git log` give the same output in the copy, and the ignored file is present

#### Scenario: Push from the copy
- **WHEN** `git push origin HEAD` is run in the copy
- **THEN** it fails with a message containing `disabled`, and the remote is unchanged

#### Scenario: Main clone with worktrees
- **WHEN** a main clone that holds `.worktrees/add-login` is copied
- **THEN** the copy has no `.worktrees` folder

#### Scenario: Detached checkout
- **WHEN** a checkout with a detached `HEAD` is copied
- **THEN** the copy's `HEAD` is detached at the same commit

#### Scenario: Scout reads the real checkout
- **WHEN** a scout session is launched
- **THEN** its working directory is the checkout it was opened with, and no copy is made

### Requirement: Working copy is separate from the clone
The working copy MUST hold every git object it needs itself and MUST NOT share a hard link with the clone. Git commands that write SHALL work in the copy and MUST NOT change the clone. Commits made later in the real checkout, and the removal of its worktree and branch, MUST NOT change the copy.

#### Scenario: Copy is writable and separate
- **WHEN** a sandboxed command in the copy writes a file, stages it, commits it and creates a branch
- **THEN** all succeed, and the clone's branches and files are unchanged

#### Scenario: Later commits do not reach the copy
- **WHEN** a commit is made in the real worktree after the copy
- **THEN** `HEAD` and `git status` of the copy are unchanged

#### Scenario: Change removed during a review
- **WHEN** the change's worktree and branch are removed and unreachable objects are pruned from the clone while the copy exists
- **THEN** `git log` and `git diff` still work in the copy

### Requirement: Failed working copy
When the branch or commit of the checkout's `HEAD` changes while it is copied, the copy SHALL be made again, at most three times in all. After the third, or on any other copy error, the launch SHALL fail: the session becomes `failed` with one `warning` activity row naming the step that failed, no process is started, and the partial copy is removed. Stopping a session during its copy SHALL take effect when the copy has finished: the session becomes `closed` and no process is started.

#### Scenario: Checkout moves during the copy
- **WHEN** a commit lands in the checkout while it is first copied, and none during the second try
- **THEN** the copy holds the new commit and its files

#### Scenario: Checkout never settles
- **WHEN** a commit lands in the checkout during each of three tries
- **THEN** the session is `failed` with a warning, no process is started and no copy remains

#### Scenario: Copy error
- **WHEN** copying the files fails
- **THEN** the session is `failed` with a warning, `session.ended` is published with reason `failed`, and no copy remains

#### Scenario: Stopped during the copy
- **WHEN** a reviewer session is stopped while its checkout is copied
- **THEN** it ends `closed`, no agent session is created for it, and its scratch folder is removed

### Requirement: Working copy across a restart
A resumed `reviewer` or `verifier` session SHALL use the working copy it was launched with. When that copy is missing, or it, its git folder or its local exclude file is a link, or its git folder leads to another one, the resume SHALL fail and MUST NOT make a new copy.

#### Scenario: Same copy after a restart
- **WHEN** an idle reviewer session has committed a file in its working copy and the daemon restarts
- **THEN** the session is resumed in the same directory with that commit

#### Scenario: Missing copy
- **WHEN** an idle reviewer session's working copy was deleted before the restart
- **THEN** the session becomes `failed` and its activity holds a warning

#### Scenario: Copy replaced by a link
- **WHEN** an idle reviewer session's working copy was replaced by a symbolic link to the real checkout, or its `.git` or `.git/info/exclude` by a link or file naming the clone's, before the restart
- **THEN** the session becomes `failed` and nothing is written to the real checkout
