## Why

Today a project can only be removed when its first clone fails or is cancelled. A user who
no longer works on a repository has no way to take it off the project list. Issue #169 adds a
guarded "Delete project" action to the project settings. It removes the project's records
without losing work in progress or files on disk.

## What Changes

- The `Maintenance` section of `/projects/<id>/settings` gets a "Delete project" action next
  to "Init specs". It asks for confirmation inline. The confirmation names the repository
  (`<owner>/<name>`) and says that the clone folder (its path) stays on disk.
- On confirm, a `deleteProject` `form` removes the project through `ProjectService.remove`.
  That call deletes the project, its settings and settings history, and publishes
  `project.removed`. The form refreshes `getProjects()` in the same request and redirects
  to `/`, where the project is no longer listed.
- While the project has work in progress (a started change, or a queued or active Shaping),
  the action is disabled and the section lists that work. The server refuses a delete
  request that arrives anyway with "The project cannot be deleted while work is in
  progress." followed by the list.
- Files on disk (the clone folder, the change worktrees) and data owned by other modules
  (changes, requests, durable docs, usage) are kept.
- An e2e Army journey covers each user scenario, and the recorded `.e2e/cache/` entries are
  committed.

## Capabilities

### New Capabilities
- `project-delete`: deleting a project from its settings. Covers the Maintenance action and
  its confirmation, the work-in-progress refusal, the delete form with its refresh and
  redirect, and what is kept (disk and other modules' data).

### Modified Capabilities

None. `project-settings` › *Removing a project* already specifies the removal this change
calls, including "MUST NOT touch any file on disk". `ui-settings-library` › *Project
maintenance* keeps "Init specs" as specified; the new action is specified in
`project-delete`.

## Impact

- `apps/web/src/lib/features/settings/`: a server use case (holder check, then remove), a
  form schema, the `deleteProject` remote form, a hook, the `MaintenanceSection` UI and copy,
  and `clonePath` added to `ProjectSettingsView`.
- `apps/web/src/lib/server/composition/`: a new `ProjectHoldersToken` bound to the same
  change, Shaping and extra holder sources that the workflow pack guard uses.
- Tests: `bun test` for the use case, schema and view; Playwright for the same-request
  refresh and redirect; e2e Army journeys in `tests/journeys/` with the recorded cache.
- No new dependencies, no DB schema change, no change to `ProjectService` or to the event
  catalog.
