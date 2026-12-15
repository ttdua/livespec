## 1. Delete use case and holders wiring

Blocked by: none

- [x] 1.1 Add `apps/web/src/lib/features/settings/server/delete-project.ts`: the `ProjectHolders` port and `deleteProject({ projects, holders }, id)`. It returns `project-held` (message "The project cannot be deleted while work is in progress: …", details `{ holders }`) without calling remove while holders exist; otherwise it returns `projects.remove(id)`. Test-first in `tests/web/settings/delete-project.test.ts` with a test-store `ProjectService` and `InMemoryHolderSource`, covering refusal, removal, double delete, the clone folder surviving and re-adding.
- [x] 1.2 Add `ProjectHoldersToken` to `apps/web/src/lib/server/composition/tokens.ts` and bind it in `wireApp` (`wire.ts`) to a merge of the same `holderSources` array the pack guard uses. Test in `tests/web/composition/wire.test.ts`: a holder added to the `InMemoryHolderSource` passed as `holderSources` is returned.
- [x] 1.3 Add `deleteProjectFormSchema` (`{ projectId }`) to `features/settings/schemas/project-settings.schema.ts`, with a case in `tests/web/settings/schemas.test.ts`.
- [x] 1.4 Add `project.clonePath` to `ProjectSettingsView` (`project-settings.service.ts`), with an assertion in `tests/web/settings/project-settings.service.test.ts`.

## 2. Delete form and Maintenance UI

Blocked by: 1

- [x] 2.1 Add the `deleteProject` form to `features/settings/remote/project-settings.remote.ts`. On success it does `void getProjects().refresh()`, then `redirect(303, "/")`. On `project-not-found` it redirects to `/`. On `project-held` it `.set`s `getProjectSettings` to a fresh view and refuses through `invalidFromDomain`.
- [x] 2.2 Add `PROJECT_HELD` and `deleteProjectPrompt(name, clonePath)` to `features/settings/domain/copy.ts`, the `use-project-delete.svelte.ts` hook, and a `ProjectDeleteForm.svelte` with the inline confirmation (`Delete project` → prompt with `Confirm delete` / `Cancel`, disabled with a holder list while `view.packs.holders` is non-empty). Render it in `MaintenanceSection.svelte` after Init specs.
- [x] 2.3 Add Playwright checks to `tests/e2e/settings.e2e.ts`: List refreshed in the same request, Server refuses a held project (form submitted against the seeded held project), and Already deleted project.
- [x] 2.4 Add the regression guard `tests/web/settings/delete-project-data.test.ts`: deleting a project through `wireApp` keeps a stored change and a usage record. The clone-folder and re-add tests live in group 1.

## 3. User journeys

Blocked by: 2

- [ ] 3.1 Add `tests/journeys/project-delete.journey.ts` with one journey each for "Delete project action / Confirmation names the repository", "Delete project action / Cancel keeps the project", "Deleting a project / Deleted project leaves the list" and "Work in progress blocks the delete / Held project cannot be deleted", seeded only through `seedSettings` from `tests/journeys/support/seed.ts`.
- [ ] 3.2 Record locally with `bun run test:journeys --workers 1`, commit the new `.e2e/cache/` entries, and confirm that `bun run test:journeys:replay` and `bun run check` pass.
