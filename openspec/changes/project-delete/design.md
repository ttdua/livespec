## Context

- `ProjectService.remove(id)` exists (`packages/projects/src/server/project-service.ts`). It
  deletes the projects module's rows, publishes `project.removed` after commit and does not
  touch disk. Clone-failure cleanup (`run-clone-job.ts`) and the dev fixture reset call it.
- Work in progress is already modelled as `Holder`s (`@livespec/projects`). They come from
  `HolderSource`s (`@livespec/packs`): `createChangeHolderSource` (started changes),
  `createShapingHolderSource` (queued or active Shapings) and any `AppAdapters.holderSources`
  (the dev fixture's `FixtureHolders`). `wireApp` builds this array once and passes it to the
  pack guard and the packs service. The project settings view already shows the holders
  through `PacksService.list(projectId).holders`.
- Project settings remote functions (`features/settings/remote/project-settings.remote.ts`)
  are `form`s that `.set` `getProjectSettings` after the edit (`edit()` helper). Refusals go
  through `invalidFromDomain`. `addProject` shows the pattern: refresh `getProjects()`, then
  `redirect(303, …)`.
- Journeys seed through `seedSettings`. It seeds the plain project `acme/settings-a` and the
  project `acme/settings-held`, which holds a fixture change "Rate limit".

## Goals / Non-Goals

**Goals:**
- Delete a project from its settings page, behind a confirmation and the holder check.
- Refresh the project list in the same request, then redirect to `/`.
- Keep `ProjectService` and its spec unchanged.

**Non-Goals:**
- Deleting files on disk or cascading to other modules (brainstorm decisions 2 and 3).
- Stopping or cancelling work in progress.
- A holder check inside the clone-failure cleanup, which keeps calling `remove` directly.

## Decisions

1. **The holder check lives in a web-layer use case, not in `ProjectService`.**
   `features/settings/server/delete-project.ts` exports
   `deleteProject({ projects, holders }, id)`. It reads the holders, refuses with
   `project-held` (details `{ holders }`) when there are any, and otherwise calls
   `projects.remove(id)`. *Alternative:* a `removeGuard` dep on `ProjectService`, like
   `packGuard`. Rejected: it would change the `project-settings` spec and make the
   clone-failure cleanup pass the guard, and that cleanup must always succeed. The check runs
   outside the store transaction, the same advisory pattern as the pack guard. A holder that
   appears between the check and the remove is not caught; that race is accepted.
2. **`ProjectHoldersToken` gives the holders.** It is a new composition token bound in
   `wireApp` to a `ProjectHolders` value
   (`{ holders(projectId): Promise<readonly Holder[]> }`) that merges the same
   `holderSources` array the pack guard uses. One source list means the pack lock and the
   delete refusal always agree, and journeys get the fixture holders for free.
   *Alternative:* call `PacksToken.list(projectId).holders`. Rejected: it couples the delete
   to the packs listing and reads every pack.
3. **The view shows holders from the existing `packs.holders`.** `ProjectSettingsView`
   only gains `project.clonePath`, for the confirmation text. The Maintenance section reads
   `view.packs.holders` to disable the action and list the work. This adds no service call,
   so the "Project settings requests do not grow with rows" requirement still holds.
4. **The remote form `deleteProject` is in `project-settings.remote.ts`** and has the schema
   `deleteProjectFormSchema = { projectId }`. On success it calls
   `void getProjects().refresh()` (imported from the `projects` feature's public `index.ts`)
   and then `redirect(303, "/")`. On `project-held` it `.set`s `getProjectSettings` to a
   fresh view and refuses through `invalidFromDomain`, using the message
   "The project cannot be deleted while work is in progress: change Rate limit, …". On
   `project-not-found` it also refreshes `getProjects()` and redirects to `/`, because the
   project is already gone, for example after a delete in another tab, and the client may
   still hold a list with it (revised after the final review).
   After a refusal the inline confirmation closes, so the holder list replaces it (revised
   after the final review).
5. **The confirmation is inline**, following the `McpRemoveForm` pattern
   (`confirming` state, then a `role="alert"` prompt with Confirm and Cancel). There is no
   dialog component. The prompt reads
   "Delete acme/settings-a? The clone folder <clonePath> stays on disk." The submit button is
   labelled `Delete project` and the confirm button `Confirm delete`.
6. **Copy lives in `features/settings/domain/copy.ts`:** `PROJECT_HELD`
   ("The project cannot be deleted while work is in progress.") and
   `deleteProjectPrompt(name, clonePath)`.

## Risks / Trade-offs

- [Holder appears after the check] → The window is milliseconds and the user acted on a
  page that showed no holder. The orphaned change rows stay readable by id and are harmless.
  This is the same trade-off as the pack guard.
- [Orphaned rows in other modules] → This follows brainstorm decision 3. A re-added project
  gets a new id, so old rows never attach to it.
- [Delete during a running first clone] → A clone in progress is not a holder, so the delete is allowed. When the clone later fails, its cleanup gets `project-not-found` and logs it at `error`, which is existing behaviour. When it succeeds, its folder stays on disk like any kept clone.
- [A stale settings tab still shows a deleted project] → The next form submission or page
  load gives 404 or redirects to `/`. Delete is idempotent from the UI's point of view.

## Journeys

Following `user-journeys` › *Journeys cover user scenarios*, only the scenarios whose actor is the user get a journey, in `tests/journeys/project-delete.journey.ts`:

- Confirmation names the repository
- Cancel keeps the project
- Deleted project leaves the list
- Held project cannot be deleted

The other scenarios are technical and are covered by `bun test` and Playwright, as listed in the plan.

## Migration Plan

None. No schema or stored data changes; rollback is a revert.

## Open Questions

None.
