# specs-export Specification

## Purpose

Defines the application's export of durable docs into `specs/` on a change branch: rendering the living docs with the change's delta into the change worktree, committing `docs(specs): export <change>` only when something changed, publishing `specs.exported` after the commit, exporting before every push of the change branch, cancellation, observability and the composition binding. Agents never write `specs/`.

## Requirements

### Requirement: Specs export service
The package `@livespec/repo-git` SHALL provide a `SpecsExport` service built from a render source (any object with `render(projectId, changeId)` returning `specs/` files, which `DurableDocs` satisfies), the `RepoWorkspace` operations it uses, `EventBus`, `IdGenerator`, `Clock`, `Logger` and `Tracer`. The package MUST NOT depend on `@livespec/durable-docs`.

#### Scenario: Service runs on fakes
- **WHEN** a `SpecsExport` is built with an in-memory render source, a `RepoWorkspace` on `InMemoryGit`, an `InMemoryEventBus`, a fixed clock and a sequential id generator, and a change is exported
- **THEN** the export succeeds and the change branch holds the rendered files

#### Scenario: No dependency on durable docs
- **WHEN** the `package.json` and the source imports of `@livespec/repo-git` are inspected
- **THEN** neither names `@livespec/durable-docs`

### Requirement: Export renders the change's docs into specs
An export of a change SHALL render the living docs with that change's delta applied and make `specs/` of the change worktree hold exactly the rendered files with their rendered bytes: rendered files are written, and every other file under `specs/` is removed. Files outside `specs/` MUST NOT change.

#### Scenario: Delta appears in the export
- **WHEN** the change's rendering holds `specs/rate-limit/spec.md` with a requirement the living docs do not have, and the change is exported
- **THEN** the change branch head holds `specs/rate-limit/spec.md` byte-identical to the rendering

#### Scenario: Stale and agent-written files are removed
- **WHEN** the change branch holds `specs/old/spec.md` and `specs/notes.md`, neither of which is in the rendering, and the change is exported
- **THEN** neither file exists on the change branch head and every rendered file does

#### Scenario: Files outside specs are untouched
- **WHEN** the change branch holds `src/app.ts` and the change is exported
- **THEN** `src/app.ts` on the new head equals its content before the export

#### Scenario: Empty rendering clears specs
- **WHEN** the change branch holds `specs/a.md` and the rendering is empty
- **THEN** the export commits the removal of `specs/a.md` and returns its sha

### Requirement: Export commit
When the export changes any file under `specs/`, it SHALL create exactly one commit on the change branch `livespec/<change>` with message `docs(specs): export <change>` and return its sha. The commit SHALL carry the identity the application's git adapter is configured with; the export MUST NOT set or override a git identity itself.

#### Scenario: Export commit message and parent
- **WHEN** change `add-login` with a non-empty rendering is exported for the first time
- **THEN** the result is the sha of the new head of `livespec/add-login`, whose message is `docs(specs): export add-login` and whose only parent is the previous head

#### Scenario: Application identity on the export commit
- **WHEN** a change is exported through a `RepoWorkspace` on a git CLI adapter configured with author and committer `livespec <livespec@localhost>`
- **THEN** the export commit's author and committer are both `livespec <livespec@localhost>`

### Requirement: Export refuses foreign changes
An export MUST be refused with `dirty`, writing and committing nothing, when the change worktree has uncommitted changes outside `specs/`, untracked files that are not excluded included; excluded files such as skill links SHALL NOT count. A rendered file outside `specs/` MUST be refused with `invalid-name`.

#### Scenario: Dirty change worktree is refused
- **WHEN** `src/a.ts` is modified without a commit in the change worktree, or an untracked `notes.txt` that is not excluded is written there, and the change is exported
- **THEN** each result is an error with code `dirty`, the head is unchanged and no event is published

#### Scenario: Excluded files do not block the export
- **WHEN** `.agents/skills/` is excluded, a file under it is written in the change worktree, and the change is exported
- **THEN** the export succeeds

#### Scenario: Rendered file outside specs is refused
- **WHEN** the render source returns a file at `src/x.md` and the change is exported
- **THEN** the result is an error with code `invalid-name` and nothing is written or committed

### Requirement: Unchanged export makes no commit
When the rendered files equal what the change branch already holds under `specs/`, the export SHALL make no commit, publish no event and return no sha.

#### Scenario: Re-export without delta changes
- **WHEN** a change is exported, then exported again with no change to its delta or the living docs
- **THEN** the second result has no sha, the branch head is unchanged and only one `specs.exported` event was published in total

#### Scenario: Empty rendering of an empty specs folder
- **WHEN** the rendering is empty and the change branch has no file under `specs/`
- **THEN** the result has no sha and no commit is made

### Requirement: Export published after commit
After an export commit, the service SHALL publish one `specs.exported` domain event whose `id` comes from `IdGenerator`, `occurredAt` from `Clock`, `projectId` is the change's project and payload holds the change id and the commit sha. A failing event handler MUST NOT fail the export; it SHALL be logged at `warn`.

#### Scenario: Event carries the commit
- **WHEN** change `C1` of project `P1` is exported with a fixed clock at time `T` and creates commit `S`
- **THEN** exactly one `specs.exported` event is published, with a generated event id, `occurredAt` `T`, project `P1` and payload `{ changeId: C1, sha: S }`

#### Scenario: Handler failure does not fail the export
- **WHEN** a subscriber of `specs.exported` throws and a change is exported with a recording logger
- **THEN** the export returns its sha and one `warn` entry is logged

### Requirement: Export before push
The service SHALL offer an export-and-push of a change that exports first and then pushes `livespec/<change>` with the guarded application push and the given credentials. When the export fails, nothing MUST be pushed. The push SHALL run whether or not the export made a commit, and its result SHALL be `{ exported }` holding the export sha or `null`.

#### Scenario: Pull request diff shows the spec changes
- **WHEN** a change whose delta adds a requirement is exported and pushed to the authenticated test server
- **THEN** the remote branch `livespec/<change>` holds the export commit, and the diff between the remote `main` and that branch contains the rendered `specs/` file with the added requirement

#### Scenario: Unchanged docs still push
- **WHEN** a change with an earlier export and a new code commit is exported and pushed with no delta change
- **THEN** no export commit is made and the remote branch is at the code commit

#### Scenario: Failed export pushes nothing
- **WHEN** the change worktree is dirty outside `specs/` and the change is exported and pushed
- **THEN** the result is an error with code `dirty` and the remote branch is unchanged

### Requirement: Export cancellation
Export and export-and-push SHALL accept an `AbortSignal`. The signal SHALL be checked before each step (render, directory commit, push). When it is aborted at a check, the operation MUST return an error with code `aborted` and run no later step; a commit already made and its published event stay, and the error SHALL carry that commit's sha in `details.exported`.

#### Scenario: Aborted before start
- **WHEN** a change is exported with an already aborted signal
- **THEN** the result is an error with code `aborted`, the render source was not called and the head is unchanged

#### Scenario: Aborted after render
- **WHEN** the signal is aborted while the render source runs
- **THEN** the result is an error with code `aborted`, no file under `specs/` is written and the head is unchanged

#### Scenario: Aborted before push
- **WHEN** the signal is aborted after the export commit and before the push
- **THEN** the result is an error with code `aborted` whose `details.exported` is the export sha, and the remote branch is unchanged

### Requirement: Export observability
Each export SHALL run in span `specs.export` and each export-and-push in span `specs.exportAndPush`. A commit SHALL be logged at `info` with the change and the sha; an unchanged export at `debug`. No log field or span attribute MUST contain a credential.

#### Scenario: Token never logged on export and push
- **WHEN** a change is exported and pushed with token `secret-token` using a recording logger and tracer
- **THEN** spans `specs.exportAndPush` and `specs.export` are recorded and no recorded message, field or attribute contains `secret-token`

### Requirement: Specs export composition binding
The composition root SHALL bind `SpecsExport` to a singleton built from the bound `DurableDocs`, `RepoWorkspace`, `EventBus`, `IdGenerator`, `Clock`, `Logger` and `Tracer`.

#### Scenario: Export resolves from the app container
- **WHEN** the app container is built with test adapters and `SpecsExportToken` is resolved twice
- **THEN** the same `SpecsExport` instance is returned
