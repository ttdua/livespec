# repo-workspace Specification

## Purpose

Defines `@livespec/repo-git`, the workbench's local checkouts:

- one main clone per project under the projects root, cloned over HTTPS with a token passed per call and reused when its `origin` names the same repository;
- the push guard (`disabled://agents-cannot-push`), so agents cannot push;
- change and unit worktrees under `.worktrees/`, the merge of a unit into its change with conflicts reported rather than resolved, and cleanup;
- the fast-forward of the main clone after a merge, and the application's guarded push of `livespec/*` branches;
- skill-link excludes.

It also covers the git CLI adapter of `GitPort`, which keeps credentials out of arguments, URLs, config and repository hooks.

## Requirements

### Requirement: Repo workspace package
The repository SHALL contain the package `@livespec/repo-git` with a `RepoWorkspace` service and a git CLI adapter of `GitPort`. The service MUST depend only on `GitPort`, `Logger`, `Tracer`, and, for clone events, the optional `EventBus`, `Clock`, `IdGenerator` and a timer function from `@livespec/contracts` and MUST NOT import the git CLI adapter.

#### Scenario: Service is built from ports
- **WHEN** a `RepoWorkspace` is constructed with an `InMemoryGit`, a no-op logger and a no-op tracer
- **THEN** opening a project, a change and a unit, merging the unit, removing both worktrees, fast-forwarding the main clone, pushing a change branch and excluding skill links all succeed against it

Scenarios that name the system git, the authenticated test server, a plain directory or the clone's files run with the git CLI adapter against real repositories; the others run against `InMemoryGit`.

#### Scenario: Service without an event bus still clones
- **WHEN** a `RepoWorkspace` is constructed without an event bus, clock or id generator and a project is opened with `events: { projectId, host }`
- **THEN** the project is cloned and no event is published

#### Scenario: Service does not import the adapter
- **WHEN** the import graph of the service sources is inspected
- **THEN** no module of the service imports a module of the git CLI adapter

### Requirement: Main clone location
The service SHALL place the main clone of repository `<owner>/<repo>` at `<projects root>/<owner>/<repo>`, where the projects root is supplied by the caller. Owner and repository names MUST match `^[A-Za-z0-9][A-Za-z0-9._-]*$` and MUST NOT end in `.git`; other names MUST be refused with `invalid-name` before any git call.

#### Scenario: Clone path from owner and repository
- **WHEN** project `acme/app` is opened with projects root `/p`
- **THEN** the returned clone path is `/p/acme/app` and that directory is a clone of the given URL on its default branch

#### Scenario: Path escape is refused
- **WHEN** a project is opened with owner `..` or repository `a/b`
- **THEN** the result is an error with code `invalid-name` and no directory is created

### Requirement: Clone with per-call credentials
The service SHALL clone over a URL whose scheme is allowed (`https:` by default) using credentials passed for that call only. The clone URL MUST NOT contain credentials and the stored `remote.origin.url` MUST equal the given URL. Credentials MUST NOT be written to any file in the clone, and MUST NOT appear in an error message or log field.

#### Scenario: Stored origin holds no token
- **WHEN** a project is cloned from the authenticated test server with a token
- **THEN** `remote.origin.url` equals the server URL without credentials and no file under the clone's `.git` directory contains the token

#### Scenario: URL with credentials is refused
- **WHEN** a project is opened with a URL of the form `https://user:token@host/acme/app.git`
- **THEN** the result is an error with code `invalid-name` and nothing is cloned

#### Scenario: Scheme outside the allowed set is refused
- **WHEN** a project is opened with `ssh://host/acme/app.git` or `file:///srv/acme/app.git` and the default allowed schemes
- **THEN** the result is an error with code `invalid-name` and nothing is cloned

#### Scenario: Wrong token is unauthorized
- **WHEN** a project is cloned from the authenticated test server with a wrong token
- **THEN** the result is an error with code `unauthorized`, its message does not contain the token and no clone directory remains

### Requirement: Reuse of an existing clone
When the clone path already holds a repository whose `origin` names the same repository, the service SHALL reuse it without cloning. Two URLs name the same repository when they are equal after removing credentials, a trailing `/` and a trailing `.git`, and lower-casing the host. A repository with another `origin` MUST be refused with `origin-mismatch`, and a non-empty directory that is not a repository with `exists`; neither MUST be modified. An empty directory is cloned into.

#### Scenario: Same origin is reused
- **WHEN** a project is opened twice, the second time with the same URL plus a trailing `.git`
- **THEN** the second call succeeds without cloning and returns the same path and head

#### Scenario: Different origin is refused
- **WHEN** the clone path holds a clone of `https://host/acme/other` and project `acme/app` is opened from `https://host/acme/app`
- **THEN** the result is an error with code `origin-mismatch` and the folder's origin is unchanged

#### Scenario: Plain folder is refused
- **WHEN** the clone path is an existing non-empty directory that is not a git repository
- **THEN** the result is an error with code `exists` and the directory's contents are unchanged

### Requirement: Worktree folder excluded in the main clone
After every clone or reuse, the service SHALL add `.worktrees/` to the clone's `.git/info/exclude`, so worktrees under the clone never make the main clone dirty.

#### Scenario: Main clone stays clean with open worktrees
- **WHEN** a project is cloned with the git CLI adapter and change `add-login` with unit `form` is opened
- **THEN** the main clone's status is clean and fast-forwarding it succeeds

#### Scenario: Exclude is restored on reuse
- **WHEN** a project is cloned with the git CLI adapter, the `.worktrees/` line is removed from its exclude file, a change is opened and the project is opened again
- **THEN** the exclude file lists `.worktrees/` once and the main clone's status is clean

### Requirement: Push guard
After every clone or reuse, the service SHALL set `remote.origin.pushurl` of the clone to `disabled://agents-cannot-push`. An ordinary `git push` from the clone or any of its worktrees MUST fail without contacting the remote.

#### Scenario: Guard is set on clone and reuse
- **WHEN** a project is cloned, its `pushurl` is removed by hand and the project is opened again
- **THEN** after each call `remote.origin.pushurl` is `disabled://agents-cannot-push`

#### Scenario: Plain push fails with the disabled URL
- **WHEN** a commit is made in a change worktree and `git push origin HEAD` is run there with the system git
- **THEN** the command exits non-zero, its stderr contains `disabled`, and the remote branch does not exist

### Requirement: Change and unit names
Change and unit names SHALL each match `^[a-z0-9]+(-[a-z0-9]+)*$` (kebab-case, so never containing `--`) and be at most 41 characters each. The service MUST refuse any other name with `invalid-name` before any git call.

#### Scenario: Invalid unit name
- **WHEN** unit `Form` of change `add-login` is opened
- **THEN** the result is an error with code `invalid-name`

### Requirement: Change worktree
The service SHALL open the worktree of change `<change>` at `<clone>/.worktrees/<change>` on the new branch `livespec/<change>`, cut from the clone's integration branch supplied by the caller. Opening a change whose worktree already exists on its branch MUST return that worktree unchanged. When the branch exists without that worktree, or the path holds a worktree on another branch, the result MUST be `exists` and nothing is changed.

#### Scenario: New change worktree
- **WHEN** change `add-login` is opened on integration branch `main`
- **THEN** a worktree exists at `<clone>/.worktrees/add-login` on branch `livespec/add-login` at the head of `main`, and its status is clean

#### Scenario: Reopening returns the existing worktree
- **WHEN** change `add-login` is opened, a commit is made in it, and it is opened again
- **THEN** the second call returns the same path at the new commit

#### Scenario: Invalid change name
- **WHEN** a change named `Add_Login`, `add--login` or a 42-character name is opened
- **THEN** the result is an error with code `invalid-name`

#### Scenario: Orphan change branch is refused
- **WHEN** branch `livespec/add-login` exists but no worktree is at `<clone>/.worktrees/add-login`, and change `add-login` is opened
- **THEN** the result is an error with code `exists` and no worktree is added

### Requirement: Unit worktree
The service SHALL open the worktree of unit `<unit>` of change `<change>` at `<clone>/.worktrees/<change>--<unit>` on the new branch `livespec/<change>--<unit>`, cut from the current head of the change branch. The change worktree MUST exist, otherwise the result is `not-found`. Reopening an existing unit worktree MUST return it unchanged; an existing unit branch without that worktree MUST be refused with `exists`.

#### Scenario: Unit branches from the change
- **WHEN** change `add-login` has a commit `C` and unit `form` is opened
- **THEN** a worktree exists at `<clone>/.worktrees/add-login--form` on branch `livespec/add-login--form` at `C`

#### Scenario: Unit of an unknown change
- **WHEN** unit `form` of a change that was never opened is opened
- **THEN** the result is an error with code `not-found`

### Requirement: Unit merge into the change
The service SHALL merge the unit branch into the change branch in the change worktree with a merge commit whose message is `Merge unit <change>--<unit>`. A merge conflict MUST be returned as an error with code `conflict` listing the conflicting paths, and the change worktree's head, files and status MUST be unchanged; the service MUST NOT resolve a conflict. A change or unit worktree with uncommitted changes MUST be refused with `dirty`.

#### Scenario: Clean unit merge
- **WHEN** unit `form` adds `form.ts` and is merged into change `add-login`
- **THEN** the change branch head is a merge commit with message `Merge unit add-login--form` whose parents are the previous change head and the unit head, and the change worktree contains `form.ts`

#### Scenario: Conflict is reported, not resolved
- **WHEN** units `a` and `b` both change `x.ts` differently, `a` is merged, then `b` is merged
- **THEN** the second result is an error with code `conflict` whose paths contain `x.ts`, the change head is still the merge of `a`, and the change worktree is clean

#### Scenario: Dirty unit is refused
- **WHEN** a unit with uncommitted changes is merged
- **THEN** the result is an error with code `dirty` and the change branch is unchanged

### Requirement: Worktree cleanup
The service SHALL remove a unit worktree together with its branch, and a change worktree together with its branch and every remaining unit worktree and branch of that change. Removal MUST refuse with `dirty` unless forced when any worktree it would remove has uncommitted changes, and then MUST remove nothing. A worktree whose folder exists and whose status cannot be read, for whatever reason, SHALL count as one with uncommitted changes; one whose folder is gone SHALL be removed without force, also when a submodule was initialised in it. A worktree with an initialised submodule SHALL count as one with uncommitted changes too, because its removal deletes the submodule's repository with every commit that was not pushed. Without `force`, git itself MUST be asked to remove without force, and its refusal SHALL be `dirty`. A locked worktree SHALL be refused with `dirty`, also with `force`; the unit worktrees removed before git refused it stay removed, with their branches kept. Removing a worktree that does not exist MUST succeed, so cleanup can be repeated. Cleanup MUST NOT touch remote branches.

#### Scenario: Unit cleanup
- **WHEN** unit `form` is merged and then removed
- **THEN** no worktree is listed at `<clone>/.worktrees/add-login--form` and branch `livespec/add-login--form` does not resolve

#### Scenario: Change cleanup removes its units
- **WHEN** change `add-login` with an open unit `form` is removed with `force`
- **THEN** neither worktree is listed, and neither `livespec/add-login` nor `livespec/add-login--form` resolves

#### Scenario: Dirty cleanup needs force
- **WHEN** a unit worktree with uncommitted changes is removed without `force`
- **THEN** the result is an error with code `dirty` and the worktree and branch still exist

#### Scenario: Dirty unit blocks change cleanup
- **WHEN** change `add-login` has a clean change worktree and a dirty unit `form`, and the change is removed without `force`
- **THEN** the result is an error with code `dirty` and both worktrees and branches still exist

#### Scenario: Cleanup is repeatable
- **WHEN** a unit that was already removed is removed again
- **THEN** the result is success

#### Scenario: Unreadable worktree needs force
- **WHEN** the `.git` file of a change worktree is gone, its folder still holds files, and the change is removed without `force`
- **THEN** the result is an error with code `dirty` and the folder still holds the files

#### Scenario: Damaged index needs force
- **WHEN** the index of a change worktree is damaged and the change is removed without `force`
- **THEN** the result is an error with code `dirty`, and the folder and the branch still exist

#### Scenario: Unsaved work in an ignored submodule
- **WHEN** a submodule of a change worktree has `ignore = all` in `.gitmodules` and holds a new file, and the change is removed without `force`
- **THEN** the result is an error with code `dirty` and the file still exists

#### Scenario: Unpushed commit in a submodule
- **WHEN** a unit worktree has a clean status and an initialised submodule with a commit that was never pushed, and the unit, or its change with a clean worktree of its own, is removed without `force`
- **THEN** the result is an error with code `dirty`, no worktree or branch is removed, and the commit can still be read

#### Scenario: Submodule that is not initialised
- **WHEN** a clean worktree lists a submodule that was never initialised there, and it is removed without `force`
- **THEN** the result is success

#### Scenario: Worktree folder deleted by hand
- **WHEN** the folder of a change worktree was deleted by hand and the change is removed without `force`
- **THEN** the result is success and the branch does not resolve

### Requirement: Main clone fast-forward
The service SHALL fetch `origin` with per-call credentials and fast-forward the main clone's integration branch to `origin/<integration branch>`, returning the new head. When the main clone has diverged or has uncommitted changes, the result MUST be an error (`not-fast-forward` or `dirty`); when it is checked out on another branch, the result MUST be `failed`. On error the main clone's branches, head and working tree MUST be unchanged; only remote-tracking refs may have moved.

#### Scenario: Main clone follows the remote after a merge
- **WHEN** a commit is added to `main` on the remote after the clone was made and the main clone is fast-forwarded
- **THEN** the main clone's `main` and working tree are at that commit, and a change opened afterwards starts from it

#### Scenario: Diverged main clone is refused
- **WHEN** the main clone has a local commit on `main` that the remote does not have and it is fast-forwarded
- **THEN** the result is an error with code `not-fast-forward` and its head is unchanged

#### Scenario: Dirty main clone is refused
- **WHEN** a tracked file of the main clone is modified and it is fast-forwarded with the git CLI adapter
- **THEN** the result is an error with code `dirty` and its head is unchanged

#### Scenario: Main clone on another branch
- **WHEN** with the git CLI adapter, the main clone is checked out on branch `tmp` and it is fast-forwarded with integration branch `main`
- **THEN** the result is an error with code `failed` and `tmp` and `main` are unchanged

### Requirement: Guarded application push
The service SHALL push a change or unit branch to the clone's `remote.origin.url` with credentials passed for that call, ignoring `remote.origin.pushurl`. The branch MUST be `livespec/<change>` or `livespec/<change>--<unit>` with names valid for a change and a unit; any other value, including refspecs, `..` or whitespace, MUST be refused with `push-refused` before any git call. A non-fast-forward update MUST be refused with `rejected` leaving the remote branch unchanged.

#### Scenario: Application push succeeds despite the guard
- **WHEN** a commit is made on change `add-login` and the application pushes `livespec/add-login` with the token to the authenticated test server
- **THEN** the push succeeds, the remote branch `livespec/add-login` is at that commit, and the clone's `pushurl` is still `disabled://agents-cannot-push`

#### Scenario: Integration branch cannot be pushed
- **WHEN** the application is asked to push `main`, then `livespec/x:main`
- **THEN** both results are errors with code `push-refused` and the remote is unchanged

#### Scenario: Diverged push is rejected
- **WHEN** on the authenticated test server, the remote branch `livespec/add-login` has a commit the change branch does not have and the application pushes the change branch
- **THEN** the result is an error with code `rejected` and the remote branch is unchanged

### Requirement: Origin re-check before credentialed calls
Before any credentialed fetch or push, the service SHALL check `remote.origin.url` again with the clone URL rules and MUST refuse a URL that fails them with `invalid-name`, sending no credentials.

#### Scenario: Rewritten origin is refused
- **WHEN** `remote.origin.url` of a clone is changed to `ssh://evil.example/x.git` and the application pushes a change branch with the default allowed schemes
- **THEN** the result is an error with code `invalid-name` and no git push runs

### Requirement: Skill link excludes
The service SHALL add the given path patterns for delivered skill links to the clone's shared `.git/info/exclude`, without adding a pattern that is already listed, so files under them never show as changes in the clone or any of its worktrees.

#### Scenario: Skill links stay out of status
- **WHEN** `.agents/skills/` is excluded and a file under it is written in a change worktree
- **THEN** the change worktree's status is clean

#### Scenario: Excludes are not duplicated
- **WHEN** the same pattern is excluded twice
- **THEN** the clone's excludes list it once

### Requirement: Git CLI adapter
The package SHALL provide a `GitPort` adapter that runs the system `git` binary and passes `describeGitContract`. It MUST pass credentials only through the environment of the command that needs them, never through arguments, URLs or config files, and MUST disable interactive prompts. Commands that carry credentials MUST NOT run repository hooks or a filesystem monitor configured in the repository, and no command SHALL run a filesystem monitor named in a git configuration file. Every command SHALL read the stored history: replacement refs, grafts and the commit-graph file MUST NOT change the parents or content of a commit it reads.

#### Scenario: Adapter passes the contract suite
- **WHEN** `describeGitContract` runs against the git CLI adapter with a local bare remote
- **THEN** every contract test passes

#### Scenario: Token is not in the process arguments
- **WHEN** the adapter clones with a token through a recording command runner
- **THEN** no recorded argument of any git command contains the token

#### Scenario: Planted hook does not see the token
- **WHEN** a `pre-push` hook and a `core.hooksPath` pointing to it that write their environment to a file are added to a clone, and the adapter pushes with a token
- **THEN** the push succeeds and the hook did not run

#### Scenario: No prompt without credentials
- **WHEN** the adapter fetches from the authenticated test server without credentials
- **THEN** it returns an error with code `unauthorized` instead of waiting for input

#### Scenario: Fsmonitor of the user configuration does not run
- **WHEN** `~/.gitconfig` names a `core.fsmonitor` program and the adapter reads the status of a clone
- **THEN** the program did not run

#### Scenario: Replacement refs do not hide a commit
- **WHEN** `git replace` or a graft gives a commit another parent or content in a clone, and the adapter reads that commit
- **THEN** it returns the stored parents and changed paths

### Requirement: Workspace serialisation per clone
Operations of the service on the same clone SHALL run one at a time; operations on different clones MAY run concurrently.

#### Scenario: Concurrent unit opens succeed
- **WHEN** units `a`, `b` and `c` of the same change are opened concurrently with the git CLI adapter
- **THEN** all three succeed and three unit worktrees are listed

### Requirement: Workspace observability
Each operation of the service SHALL run in a span named `repo.<operation>` and log its outcome through the `Logger` port. A unit merge conflict MUST be logged at `warn` with the conflicting paths, and a failed main clone fast-forward at `error`. No log field or span attribute MUST contain a token.

#### Scenario: Conflict is logged
- **WHEN** a unit merge conflicts on `x.ts` with a recording logger
- **THEN** one `warn` entry carries the change, the unit and the path `x.ts`

#### Scenario: Failed fast-forward is logged
- **WHEN** a diverged main clone is fast-forwarded with a recording logger
- **THEN** one `error` entry carries the owner, the repository and the code `not-fast-forward`

#### Scenario: Token never logged
- **WHEN** a project is cloned and pushed with token `secret-token` using a recording logger and tracer
- **THEN** no recorded message, field or attribute contains `secret-token`

### Requirement: Composition binding
The composition root SHALL bind `GitPort` to the git CLI adapter and `RepoWorkspace` to a singleton built from the bound `GitPort`, `Logger` and `Tracer`.

#### Scenario: Workspace resolves from the app container
- **WHEN** the app container is built with test adapters and `RepoWorkspaceToken` is resolved twice
- **THEN** the same `RepoWorkspace` instance is returned, built from the bound git port

### Requirement: Directory commit in a change worktree
The service SHALL offer an operation that makes one directory of a change worktree hold exactly a given set of files and commits it with a given message when anything changed, returning the new commit sha, or no sha when nothing changed. Uncommitted changes inside the directory SHALL be replaced. The operation SHALL run in the clone's serial queue and in span `repo.commitDirectory`.

#### Scenario: Directory replaced and committed
- **WHEN** change `add-login` has committed `specs/old.md` and `specs/keep.md`, and its `specs` directory is committed with files `specs/keep.md` (new content) and `specs/new.md`
- **THEN** the result is the sha of the new head, whose message is the given one and whose only parent is the previous head, the head holds `specs/keep.md` and `specs/new.md` but not `specs/old.md`, and the change worktree is clean

#### Scenario: Same files make no commit
- **WHEN** the `specs` directory of a change is committed twice with the same files
- **THEN** the second result has no sha and the change head is unchanged

#### Scenario: Uncommitted edits inside the directory are replaced
- **WHEN** `specs/x.md` is written without a commit in the change worktree and the `specs` directory is committed with no files
- **THEN** no commit is made, `specs/x.md` no longer exists and the change worktree is clean

### Requirement: Directory commit refusals
A directory commit MUST be refused, checked in this order: with `invalid-name` before any git call when the directory is not a relative path without an empty, `.` or `..` segment, a given file lies outside it, or two given files have the same path; with `not-found` when the change worktree does not exist; with `dirty`, changing nothing, when the change worktree has uncommitted changes outside the directory, untracked files that are not excluded included.

#### Scenario: Dirty outside the directory is refused
- **WHEN** `src/a.ts` is modified and not committed in change `add-login` and its `specs` directory is committed
- **THEN** the result is an error with code `dirty`, the head is unchanged and no file under `specs/` was written

#### Scenario: File outside the directory is refused
- **WHEN** the `specs` directory is committed with a file `src/a.ts`, a file `specs//a.md`, two files both at `specs/a.md`, or a directory `../specs`
- **THEN** the result is an error with code `invalid-name` and nothing is written

#### Scenario: Unknown change
- **WHEN** the `specs` directory of a change that was never opened is committed
- **THEN** the result is an error with code `not-found`

#### Scenario: Invalid directory wins over unknown change
- **WHEN** directory `../specs` of a change that was never opened is committed
- **THEN** the result is an error with code `invalid-name`

#### Scenario: Untracked file outside the directory is dirty
- **WHEN** an untracked `notes.txt` that is not excluded is written in the change worktree and its `specs` directory is committed
- **THEN** the result is an error with code `dirty`

### Requirement: Temporary verify worktree
The service SHALL resolve a base revision of a change's clone to a full commit sha, and open a temporary worktree for run id `<id>` at `<clone>/.worktrees/.verify-<id>`, on the new branch `livespec-verify/<id>` cut from a given sha. It SHALL remove that worktree and its branch even when the worktree has changes, and removing one that does not exist MUST succeed. These operations MUST NOT change any change or unit worktree.

#### Scenario: Base revision resolves to a sha
- **WHEN** `main` of a clone is resolved
- **THEN** the result is the 40-character sha of the head of `main`

#### Scenario: Temporary worktree at the base
- **WHEN** change `add-login` has a commit on its branch, and a temporary worktree for run `r1` is opened at the sha of `main`
- **THEN** a worktree exists at `<clone>/.worktrees/.verify-r1` on branch `livespec-verify/r1` at that sha, and the change worktree's head, branch and status are unchanged

#### Scenario: Removal is forced and repeatable
- **WHEN** a file is written in the temporary worktree of run `r1` and it is removed twice
- **THEN** both removals succeed, no worktree is listed at `<clone>/.worktrees/.verify-r1`, and `livespec-verify/r1` does not resolve

### Requirement: Temporary verify worktree operations
An unknown revision MUST fail with `not-found`, and opening a temporary worktree whose path or branch exists MUST fail with `exists`. Resolving, opening and removing a temporary verify worktree SHALL each run through the per-clone serial queue, in a span named `repo.resolve-commit`, `repo.open-verify-base` or `repo.remove-verify-base`. A guarded application push of a `livespec-verify/` branch MUST be refused with `push-refused`.

#### Scenario: Verify branches are never pushed
- **WHEN** the application pushes branch `livespec-verify/r1`
- **THEN** the result is an error with code `push-refused` and no git push runs

#### Scenario: Unknown revision
- **WHEN** revision `no-such-branch` is resolved
- **THEN** the result is an error with code `not-found`

### Requirement: Temporary verify worktree id
A temporary verify worktree's run id MUST match `^[a-z0-9][a-z0-9-]*$`; any other id MUST be refused with `invalid-name` before any git call.

#### Scenario: Invalid temporary worktree id
- **WHEN** a temporary worktree is opened for run id `../x`
- **THEN** the result is an error with code `invalid-name` and no worktree is added

### Requirement: Clone progress events
When the caller of `openProject` passes `events: { projectId, host }` and the service, built with an event bus, clock and id generator, performs a clone, the service SHALL publish `project.clone-progress` (`repo`, `phase`, `percent`) events for that clone and finally `project.clone-finished` (`repo`, `outcome`) with the `projectId` of the caller; `repo` is `{ host, owner, name }` from the given `host` and the opened `owner` and repository name. Progress events of one clone MUST be published at most once per 250 ms (a window opened by a timer that the service takes from its dependencies, so tests control it), and a newer pending value MUST be published before `project.clone-finished` so no progress event follows it. A clone that succeeds MUST end its progress at `resolving` with `percent` 100, even when git reported no such line, and `project.clone-finished` MUST then have outcome `succeeded`. A failed clone MUST publish `project.clone-finished` with outcome `failed`. A call that reuses an existing clone, is refused before cloning, passes no `events`, or belongs to a service built without an event bus MUST publish nothing. A failing event bus MUST be logged and MUST NOT change the result of the call. Events and their log entries MUST NOT contain a token.

#### Scenario: Progress ends at 100 on success
- **WHEN** a project is opened with `events` against an `InMemoryGit` remote that reports progress 10, 50 and 100
- **THEN** the bus received `project.clone-progress` events whose last has phase `resolving` and percent 100, followed by `project.clone-finished` with outcome `succeeded`, all with the caller's project id

#### Scenario: Progress is throttled
- **WHEN** a clone reports twenty progress values within 100 ms with a controlled clock
- **THEN** the first value is published at once, nothing else is published inside the 250 ms window, and the pending last value is published when the window ends or, at the latest, by the flush before `project.clone-finished` (the only publish exempt from the window)

#### Scenario: Success without a final git line still ends at 100
- **WHEN** a clone succeeds and git reported no progress at all
- **THEN** the last `project.clone-progress` has phase `resolving` and percent 100 and is followed by `project.clone-finished` with outcome `succeeded`

#### Scenario: Failed clone is reported
- **WHEN** a project is opened with `events` and a wrong token
- **THEN** the result is an error with code `unauthorized` and the last event is `project.clone-finished` with outcome `failed`

#### Scenario: Payload names the repository
- **WHEN** project `acme/app` is opened with `events: { projectId, host: "github.com" }`
- **THEN** every progress and finish event has `repo` equal to `{ host: "github.com", owner: "acme", name: "app" }`

#### Scenario: Reuse and refusal publish nothing
- **WHEN** an existing clone is reused with `events`, and a URL with credentials is refused with `events`
- **THEN** no `project.clone-progress` or `project.clone-finished` event is published

#### Scenario: Failing bus does not fail the clone
- **WHEN** the event bus rejects every publish during a clone
- **THEN** the clone succeeds and every failed publish is logged at `warn` without a token and the returned project clone is unchanged

### Requirement: Clone cancellation
The caller of `openProject` MAY pass `signal` (an `AbortSignal`) among its options, with or without `events`. When the signal aborts before or during the clone, the service SHALL stop the git process, remove the directory the call created, return an error with code `failed` whose `details.cancelled` is `true`, and, when `events` and an event bus are present, publish `project.clone-finished` with outcome `cancelled` as the last event of that clone. A cancel without `events` MUST work the same and publish nothing. A path that existed before the call MUST NOT be removed. A signal that aborts after the clone finished MUST change nothing. Cancelling MUST release the per-clone queue, so a later open of the same project runs.

#### Scenario: Cancelled clone leaves no directory
- **WHEN** a clone with the git CLI adapter is aborted while git is receiving objects
- **THEN** the result is an error with code `failed` and `details.cancelled` true, the clone path does not exist, no git process of that clone is left running, and the last event is `project.clone-finished` with outcome `cancelled`

#### Scenario: Abort before the call
- **WHEN** a project is opened with an already aborted signal and no existing clone
- **THEN** no clone call is made, no directory is created and the last event is `project.clone-finished` with outcome `cancelled`

#### Scenario: Cancelled clone can be retried
- **WHEN** a clone is cancelled and the same project is opened again without a signal
- **THEN** the second call succeeds and returns a clone of the URL

#### Scenario: Late abort changes nothing
- **WHEN** the signal aborts after the clone finished
- **THEN** the returned clone is unchanged, the directory exists and no further event is published

#### Scenario: Cancel works without events
- **WHEN** a project is opened with only a `signal` and the signal aborts during the clone
- **THEN** the result is an error with code `failed` and `details.cancelled` true, no directory remains and nothing is published

#### Scenario: Existing directory survives a cancel
- **WHEN** a clone into an existing empty directory is aborted
- **THEN** the directory still exists and holds no repository files

### Requirement: Git CLI clone progress and cancel
The git CLI adapter SHALL run `git clone --progress` when the caller passes `onProgress`, parse the progress lines git writes to standard error (`Counting objects` and `Compressing objects`, with or without a `remote: ` prefix, as phase `counting`, `Receiving objects` as `receiving`, `Resolving deltas` as `resolving`; each with its percent; lines without a percent and other lines, such as `Enumerating objects` and `Updating files`, are ignored) and report each change to `onProgress` as it arrives. A report that would lower the percent inside its phase MUST be suppressed. The adapter MUST NOT report `resolving` at 100 twice. An aborted `signal` MUST kill the git process (graceful signal first, then a forced kill after a grace period) and remove the target directory when the call created it. A successful clone with `onProgress` MUST end with a report of `resolving` at 100, which the adapter reports itself when git printed no such line. Standard error text MUST NOT reach `onProgress` or the logs unparsed, and a token MUST NOT appear in any argument or reported value.

#### Scenario: Real clone reports ordered progress
- **WHEN** the adapter clones a local repository over the authenticated test server with `onProgress`
- **THEN** every report has a known phase and an integer percent from 0 to 100, percents never decrease within a phase and the adapter reports nothing after the clone ends

#### Scenario: Progress lines are parsed from carriage-return output
- **WHEN** a recording command runner emits `Receiving objects:  45% (9/20)\rReceiving objects: 100% (20/20)` in two chunks that split a line
- **THEN** `onProgress` receives `receiving` 45 and `receiving` 100 once each and nothing for the split fragment

#### Scenario: Abort kills the process
- **WHEN** the signal aborts while a never-ending fake process runs
- **THEN** the process receives the graceful kill, then the forced kill after the grace period, and the result is `failed` with `details.cancelled` true

#### Scenario: Token stays out of progress
- **WHEN** the adapter clones with a token and `onProgress` through a recording command runner
- **THEN** no recorded argument and no reported progress value contains the token

### Requirement: Hooks of the project only
The commits, merges and new worktrees the application makes SHALL run the hooks installed in the clone: those in its `hooks` folder, or in the `core.hooksPath` of the clone's own configuration when it has one. No git command of the application SHALL run a hook that comes from the user or system configuration, neither from a hooks folder named there nor from a hook defined in a configuration file (git 2.54 and later), and a new clone MUST NOT receive hooks from a configured template folder. Hooks defined in the clone's own configuration file SHALL NOT run either. On a git that cannot switch such hooks off by event (seen with 2.54.0), those defined in a configuration file are not stopped, also for commands that carry credentials. On every other git, commands that carry credentials run no hooks at all, as *Git CLI adapter* says.

#### Scenario: Lefthook hooks run
- **WHEN** `lefthook install` was run in a clone with `pre-commit`, `commit-msg`, `pre-merge-commit` and `post-checkout` commands, and the application adds a worktree, commits in it and merges its branch
- **THEN** each of the four commands ran

#### Scenario: Failing project hook stops the commit
- **WHEN** the clone's `pre-commit` hook fails and the application commits
- **THEN** the result is an error and no commit is made

#### Scenario: Hook of the user configuration does not run
- **WHEN** `~/.gitconfig` sets `core.hooksPath` to a folder with `pre-commit` and `post-checkout` hooks, and the application adds a worktree, commits and merges in a clone with hooks of its own
- **THEN** the hooks of that folder did not run and the clone's hooks did

#### Scenario: Hook defined in a configuration file does not run
- **WHEN** `~/.gitconfig`, or a file it includes conditionally, defines a `[hook]` for `pre-commit`, `post-checkout` and `reference-transaction`, and the application commits, adds a worktree, fetches, and clones with a token, on git 2.56
- **THEN** the defined program never ran, and the clone's own `pre-commit` and `post-checkout` hooks did

#### Scenario: Template hooks do not reach a clone
- **WHEN** `~/.gitconfig` sets `init.templateDir` to a folder with a `pre-commit` hook and a project is cloned
- **THEN** the clone holds no such hook

### Requirement: Main clone fetch
The service SHALL fetch the main clone of a repository with credentials passed for that call, without changing its checked out branch, its index, its files or any local branch, whatever branch it is on and also when it has uncommitted changes. It SHALL check `remote.origin.url` before the fetch as before any other credentialed call, and SHALL run one after another with the other operations on that clone.

#### Scenario: Fetch of a dirty clone on another branch
- **WHEN** the main clone has an uncommitted change and is on branch `work`, the remote `main` gained a commit, and the clone is fetched
- **THEN** the commit can be read in the clone, and its branch, head and uncommitted change are as before

#### Scenario: Fetch with a changed origin
- **WHEN** `remote.origin.url` of the clone was changed to a URL that the clone rules refuse, and the clone is fetched with a token
- **THEN** the result is an error with code `invalid-name` and no credentials are sent

### Requirement: Failed clone progress reports
A progress consumer that throws MUST NOT stop the clone and SHALL be logged as one warning per clone, with the error name only. A progress event that cannot be built SHALL be logged as a warning with the project id, and the later ones SHALL still be published.

#### Scenario: Throwing progress consumer
- **WHEN** the consumer of a clone's progress throws on every report
- **THEN** the clone succeeds and one warning is logged

#### Scenario: Failed progress event
- **WHEN** building one progress event of a clone throws
- **THEN** the clone succeeds, one warning names the project, and the next progress event is published

### Requirement: Failed clean-up of a clone
When a clone was cancelled or failed and what it wrote cannot be removed, the result of the clone SHALL stay the one of the cancellation or failure, and one warning with the error code and without a path SHALL be logged.

#### Scenario: Cancelled clone cannot be removed
- **WHEN** a clone is cancelled and removing its target folder fails
- **THEN** the result is `failed` with `details.cancelled` true, `project.clone-finished` has outcome `cancelled`, and one warning holds the error code
