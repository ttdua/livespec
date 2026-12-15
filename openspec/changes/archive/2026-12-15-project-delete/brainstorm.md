## Design Summary

Issue ttdua/livespec#169 settles this scope: a "Delete project" action in the project
settings `Maintenance` section, next to "Init specs". A confirmation names the repository.
On confirm, the project, its settings and its history are removed through
`ProjectService.remove`. The change is published so the project list updates, and the user
lands back on the project list without the project. The delete is a SvelteKit `form` that
refreshes `getProjects()` in the same request and redirects to `/`. Every user scenario gets
one e2e Army journey, and the recorded cache is committed.

The brainstorm only settled the three open questions:

1. **Work in progress blocks the delete.** A project that has a started change or a queued or
   active Shaping cannot be deleted. The section lists those holders by kind and title. The
   holders are the ones that already lock the workflow pack (`HolderSource`: the changes and
   Shapings holder sources). Sessions always belong to a change or a Shaping, so they are
   covered without a separate check. Nothing is stopped automatically.
2. **Files on disk are kept.** The clone folder and any change worktrees stay where they are.
   The confirmation says so and shows the clone path. Adding the same repository again reuses
   that clone (existing Add project behaviour).
3. **Data owned by other modules is kept.** Changes, requests, durable docs and usage records
   keyed by the old project id are not deleted. Usage reports keep their history. A re-added
   project gets a new id, so the old data is never attached to it.

Existing requirements this builds on, without altering them:

- `project-settings` › *Removing a project*: removal deletes only what the projects module
  stores, MUST NOT touch any file on disk, and publishes `project.removed`. Decisions 2 and 3
  follow this requirement as written.
- `ui-settings-library` › *Project maintenance*: the `Maintenance` section offers
  "Init specs". This change adds a second action to that section and leaves "Init specs"
  unchanged.
- `ui-connections-projects` › *Project list* and *Mutations and live queries*: the list shows
  every stored project and updates live. A deleted project simply no longer appears.
- `ui-connections-projects` › *Failed or cancelled clone removes the project*: this flow
  already calls `ProjectService.remove`. It needs no holder check and is unchanged.

## Alternatives Considered

### Alternative A: Stop the work in progress, then delete
- **Approach**: On confirm, stop every session, cancel started changes and Shapings, then remove the project.
- **Pros**: The delete always succeeds and the user takes one step.
- **Cons**: Needs stop and cancel ports into change-lifecycle, shapings and session-pool. It can silently throw away agent work, and a partial failure leaves the project half torn down.
- **Why not chosen**: Destructive side effects the user did not see. The refusal is safer and reuses the existing holder sources.

### Alternative B: Delete the clone folder and worktrees too (always, or behind a checkbox)
- **Approach**: Remove `<projectsRoot>/<owner>/<repo>/` including `.worktrees/`, either always or when the user ticks "Also delete the clone folder".
- **Pros**: Frees disk space and leaves no leftover folder.
- **Cons**: Cannot be undone, and unpushed work in worktrees is lost. It contradicts the specified "MUST NOT touch any file on disk", needs a new filesystem port and adapter, and a re-add has to clone again.
- **Why not chosen**: It loses data with no recovery. Keeping the folder costs only disk space, which the user can free by hand.

### Alternative C: Cascade-delete the project's data in other modules
- **Approach**: Each module subscribes to `project.removed` and deletes its changes, requests, docs and usage rows.
- **Pros**: Leaves no orphaned rows.
- **Cons**: Touches many modules and their migrations and contract tests, and usage reports lose history.
- **Why not chosen**: The scope is far beyond this change. Orphaned rows are harmless because a re-add gets a new id.

## Agreed Approach

Refuse while holders exist, keep files on disk and keep other modules' data. All three
recommendations were accepted as proposed. The delete is a guarded, reversible-on-disk
operation: it removes only the projects module's records, and only when no work is in
progress.

## Key Decisions

- Holders (started changes, queued or active Shapings) block the delete, and the UI lists them.
- The clone folder and worktrees stay on disk. The confirmation names the repository and shows the clone path that stays.
- Data in changes, requests, durable docs and usage is kept.
- `ProjectService.remove` keeps its current contract. The clone-failure cleanup keeps calling it without a holder check.

## Open Questions

None.
