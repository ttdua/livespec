# Project Delete Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Delete a project from its settings page, refused while work is in progress, keeping files on disk and other modules' data.

**Architecture:** A web-layer use case `deleteProject` checks the holders from a new `ProjectHoldersToken`, then calls the unchanged `ProjectService.remove`. The token is bound in `wireApp` to the same `holderSources` the pack guard uses. A settings `form` wraps the use case: on success it refreshes `getProjects()` and redirects to `/`. The `Maintenance` section gains an inline-confirmed `ProjectDeleteForm`.

**Tech Stack:** SvelteKit 3 remote functions (`form`, `query`), Svelte 5, Valibot, `bun:test`, Playwright, e2e Army.

## Global Constraints

- Bun only. Pin exact versions. No new dependency, no DB schema change, no change to `ProjectService`, `@livespec/projects` or the event catalog.
- Use `#lib` imports in `apps/web`. A cross-feature import goes through the feature's `index.ts` (`#lib/features/projects/index.ts` exports `getProjects`).
- Copy is verbatim:
  - `PROJECT_HELD = "The project cannot be deleted while work is in progress."`
  - the server refusal message: `"The project cannot be deleted while work is in progress: " + holders.map(h => `${h.kind} ${h.title ?? h.id}`).join(", ")`
  - `deleteProjectPrompt(name, clonePath) = `Delete ${name}? The clone folder ${clonePath} stays on disk.``
  - button labels `Delete project`, `Confirm delete`, `Cancel`
  - holder line `${kind}: ${title ?? id}`
- GET has no side effects; the delete is a POST `form`.
- No new lint suppression.
- TDD: each test fails before its code exists.
- Skills: `coding-standards`, `svelte-coding-standards`, `e2e-army-testing`.

## Review Focus

- **A double submit, or two tabs.** The second submit finds no project. It must redirect to `/` and must not fail with 500 (Task 2, "Already deleted project").
- **A holder appears after the page loaded.** The server must refuse even though the button was enabled. The refusal must show the holder and leave the project (Task 2, "Server refuses a held project").
- **A malformed project id posted to the form.** It must not reach the services. `projectOf` gives 404, as the other settings forms do (Task 1 schema test, Task 2 reuses `projectOf`).
- **Confirm pressed while the request is pending.** `Confirm delete` is disabled while `form.pending > 0` (Task 2 component).
- **Removal error other than not-found.** Only `project-held` and `project-not-found` are handled. Any other error is a defect and surfaces as 500 through SvelteKit; that error does not exist in the `remove` signature today (Task 1 return type).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ProjectHolders` | new | `type ProjectHolders = { holders(projectId: ProjectId): Promise<readonly Holder[]> }` (`Holder` from `@livespec/projects`), in `apps/web/src/lib/features/settings/server/delete-project.ts` | no |
| `deleteProject` (use case) | new | `function deleteProject(deps: { projects: Pick<ProjectService, "remove">; holders: ProjectHolders }, id: ProjectId): Async<Project, "project-held" \| "project-not-found">`. On `project-held` the details are `{ holders: readonly Holder[] }` | no |
| `ProjectHoldersToken` | new | `token<ProjectHolders>("ProjectHolders")` in `apps/web/src/lib/server/composition/tokens.ts`, bound in `wireApp` to `{ holders: async (id) => (await Promise.all(holderSources.map((s) => s.holders(id)))).flat() }` | no |
| `deleteProjectFormSchema` | new | `v.object({ projectId: projectIdSchema })` in `features/settings/schemas/project-settings.schema.ts` | no |
| `deleteProject` (remote form) | new | `form(deleteProjectFormSchema, …)` exported from `features/settings/remote/project-settings.remote.ts`. It imports the use case as `deleteProject as removeProject`. Branches in this order: ok → `void getProjects().refresh(); redirect(303, "/")`; `project-not-found` → `void getProjects().refresh(); redirect(303, "/")` (revised after the final review, with the user's approval: a second tab may still hold the removed project in its list); `project-held` → read a fresh view with `projectSettingsView(...)` (not `viewOf`, which throws 404). If the project is gone by then, `redirect(303, "/")`; otherwise `getProjectSettings(projectId).set(view)` then `invalidFromDomain(error)` | yes (web remote endpoint) |
| `ProjectSettingsView.project.clonePath` | modified | adds `readonly clonePath: string` to `ProjectSettingsView["project"]` | no |
| `PROJECT_HELD`, `deleteProjectPrompt` | new | `const PROJECT_HELD: string`; `deleteProjectPrompt(name: string, clonePath: string): string` in `features/settings/domain/copy.ts` | no |
| `useProjectDelete` | new | `function useProjectDelete(onRefused: () => void): { readonly form: typeof deleteProject; readonly enhanced: ReturnType<typeof deleteProject.enhance> }` in `features/settings/hooks/use-project-delete.svelte.ts`. `onRefused` runs when the server answers with issues instead of redirecting. Revised in the user-approved follow-up "close the confirmation after a refusal"; it was `useProjectDelete(): { readonly form }` | no |
| `useDeleteConfirmation` | new | `function useDeleteConfirmation(held: () => boolean): { readonly confirming: boolean; open(): void; cancel(): void; focusOnMount; focusIfRestored; focusReasonIfRestored }` (the last three are `Attachment<HTMLElement>`) in `features/settings/hooks/use-delete-confirmation.svelte.ts`. Added by the final-review fix wave and iteration 3 | no |

The remote form is "public" only in the sense of a browser-callable endpoint (design Decision 4). No package API changes.

---

## Task 1: Delete use case and holders wiring — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/features/settings/server/delete-project.ts`
- Create: `tests/web/settings/delete-project.test.ts`
- Modify: `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`
- Modify: `apps/web/src/lib/features/settings/schemas/project-settings.schema.ts`, `apps/web/src/lib/features/settings/server/project-settings.service.ts`
- Test: `tests/web/composition/wire.test.ts`, `tests/web/settings/schemas.test.ts`, `tests/web/settings/project-settings.service.test.ts`

**Interfaces:** Produces `ProjectHolders`, `deleteProject` (use case), `ProjectHoldersToken`, `deleteProjectFormSchema` and `ProjectSettingsView.project.clonePath` (see Contracts).

- [ ] **Step 1: Write failing use-case tests** in `tests/web/settings/delete-project.test.ts`. Build a real `ProjectService` with `createProjectService` over `createTestStore` with `projectsMigrations` and `sqliteRepositories`, plus an `InMemoryEventBus`. Then call `createAppSettingsService(sameDeps).ensure(root)`, where `root` is a `mkdtemp` dir, because `add` throws "app settings missing" otherwise (see `tests/web/dev-fixture/seed-options.test.ts:118`). Clone paths become `<root>/ls_projects/acme/api`; read the real value from `project.clonePath`. Holders come from an `InMemoryHolderSource` from `@livespec/packs/fakes` (`holders.add(projectId, holder)`), passed directly as `ProjectHolders`. Tests:
  - `"removes a project without holders"`: add `acme/api`, then `deleteProject`. The result is ok, `projects.list()` is `[]`, and `bus.published.at(-1)?.type === "project.removed"`.
  - `"refuses while a change holds the project"`: add a holder `{ kind: "change", id: "c1", title: "Rate limit" }`. The result is `!ok` with `error.code === "project-held"` and `error.message === "The project cannot be deleted while work is in progress: change Rate limit"`. `error.details.holders` has length 1. The project is still listed, and no `project.removed` event is published.
  - `"lists every holder, falling back to the id"`: holders `change` with title "Rate limit" and `shaping` with id `s1` and no title. The message ends with `change Rate limit, shaping s1`.
  - `"unknown project is project-not-found"`: `deleteProject` on `idOf("project", "nope")` gives `project-not-found`.
  - `"deleting twice publishes one event"` (spec *Already deleted project*): add, delete, delete again. The second result is `project-not-found`, and `bus.published` has exactly one `project.removed`.
  - `"clone folder survives"` (spec *Clone folder survives*): add the project, `mkdir -p` its `clonePath`, write `<clonePath>/README.md`, delete, and assert that the file still exists with the same content. `rm` the temp dir in `afterEach`.
  - `"re-adding after delete gives a new id"` (spec *Re-adding after delete*): add, delete, add again. The add is ok and the new id differs from the old one.
- [ ] **Step 2: Run** `bun test tests/web/settings/delete-project.test.ts`. Expected: FAIL because the module is not found.
- [ ] **Step 3: Implement** `ProjectHolders` and `deleteProject` in `delete-project.ts` with the signature from Contracts. Read the holders first, then call `remove` only when there are none. Build the message per Global Constraints with `domainError("project-held", message, { holders })`.
- [ ] **Step 4: Run** the same test. Expected: PASS.
- [ ] **Step 5: Wiring test.** In `tests/web/composition/wire.test.ts`, add `test("project holders merge the pack guard's holder sources", …)`, using `"workflow packs: bundled pack, guard and pack skills"` (`wire.test.ts:335`) as the setup template: `wireApp` with `holderSources: [holders]` (an `InMemoryHolderSource` holding `{ kind: "shaping", id: "s1", title: "Spike" }` for `p1`). Expect `await app.resolve(ProjectHoldersToken).holders(idOf("project","p1"))` toEqual `[{ kind: "shaping", id: "s1", title: "Spike" }]`, and `[]` for `p2`. Run it; expected FAIL.
- [ ] **Step 6: Implement** `ProjectHoldersToken` in `tokens.ts` and bind it in `wireApp` next to `PacksToken` with `value(...)` over the existing `holderSources` const. Run it; expected PASS.
- [ ] **Step 7: Schema and view tests.**
  - `schemas.test.ts`: `deleteProjectFormSchema` accepts `{ projectId: "p1" }` and rejects `{}` and `{ projectId: "" }`.
  - `project-settings.service.test.ts`: the stub project gains `clonePath: "/home/u/ls_projects/acme/demo"`, and the view's `project.clonePath` equals it. The existing call-count test is unchanged, so the view makes no new service call.
  - Run them; expected FAIL.
- [ ] **Step 8: Implement** the schema and `clonePath` in the view (`project.value.clonePath`). Run `bun test tests/web/settings tests/web/composition/wire.test.ts`. Expected: PASS.
- [ ] **Step 9: Run** `bun run typecheck && bun run lint`. Expected: no errors.
- [ ] **Step 10: Commit** `feat(settings): add project delete use case and holders token`.

---

## Task 2: Delete form and Maintenance UI — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `apps/web/src/lib/features/settings/remote/project-settings.remote.ts`
- Modify: `apps/web/src/lib/features/settings/domain/copy.ts`
- Create: `apps/web/src/lib/features/settings/hooks/use-project-delete.svelte.ts`
- Create: `apps/web/src/lib/features/settings/components/ProjectDeleteForm.svelte`
- Modify: `apps/web/src/lib/features/settings/components/MaintenanceSection.svelte`
- Modify: `tests/e2e/settings.e2e.ts`
- Create: `tests/web/settings/delete-project-data.test.ts` (data kept)

**Interfaces:**
- Consumes (Task 1): `deleteProject` (use case), `ProjectHoldersToken`, `deleteProjectFormSchema`, `view.project.clonePath`.
- Produces: the remote form `deleteProject`, `useProjectDelete`, `PROJECT_HELD`, `deleteProjectPrompt`.

- [ ] **Step 1: Write the failing Playwright checks** in `tests/e2e/settings.e2e.ts`. Each one runs `seedSettings(page)` after the existing `beforeEach` reset.
  - `"List refreshed in the same request"`: open `/projects/${projectId}/settings` and `whenHydrated`. Record the request URLs that contain `/_app/remote/` and `getProjects`. Click `Delete project`, then `Confirm delete`. Expect the URL to be `/` and `getByText("github.com/acme/settings-a")` to have count 0 while `github.com/acme/settings-held` is visible. Then `untilQuiet` and expect no recorded `getProjects` request after the form response.
  - `"Server refuses a held project"`: open the settings of `heldProjectId` (already held by "Rate limit" through `seedSettings`; no new fixture command). The button is disabled, so the technical check bypasses the UI guard: `locator.evaluate((b) => b.removeAttribute("disabled"))` on `Delete project`. Then click it and click `Confirm delete`. Expect the text `The project cannot be deleted while work is in progress: change Rate limit`, and `/` still lists `github.com/acme/settings-held`. The "no event" half of the scenario is covered by the use-case test in Task 1.
  - `"Already deleted project"`: open the settings of `projectId` in page A. In page B of the same context, delete it through the UI (the spec scenario's two tabs). Back on page A, click `Delete project` → `Confirm delete`. Expect the URL to be `/` and no response with status ≥ 500. The "no event" half is covered by `"deleting twice publishes one event"` in Task 1.
  - Run `bun run test:e2e -- tests/e2e/settings.e2e.ts`. Expected: FAIL because there is no `Delete project` button.
- [ ] **Step 2: Implement the remote form** `deleteProject` in `project-settings.remote.ts`, per Contracts. Resolve `ProjectsToken` and `ProjectHoldersToken` from `scope()`. Use `projectOf` for the id. Import `getProjects` from `#lib/features/projects/index.ts`. Do not reuse `edit()` for the success path, because the view is gone after a removal.
- [ ] **Step 3: Implement the copy** (`PROJECT_HELD`, `deleteProjectPrompt`) and the `useProjectDelete` hook, which returns `{ form: deleteProject }` like `useSpecInit`.
- [ ] **Step 4: Implement `ProjectDeleteForm.svelte`** (props `view: ProjectSettingsView`), modelled on `McpRemoveForm.svelte`:
  - a hidden `projectId` input;
  - a `confirming` `$state`, set to true only by the `Delete project` click handler. The holder state does not touch it: the UI disable is a hint, and the server stays the guard that the held e2e check exercises;
  - when `view.packs.holders.length > 0`: the button is disabled, followed by `<p>{PROJECT_HELD}</p>` and a `<ul>` of `kind: title ?? id`;
  - when confirming: `<p role="alert">{deleteProjectPrompt(view.project.name, view.project.clonePath)}</p>` plus `Confirm delete` (`variant="destructive"`, disabled while `form.pending > 0`) and `Cancel`;
  - `FieldIssues` with `rootIssues(form.fields.allIssues())`.

  Render it in `MaintenanceSection.svelte` after the Init specs `<form>` (a separate form, not nested).
- [ ] **Step 5: Run** the three Playwright checks. Expected: PASS.
- [ ] **Step 6: Data-kept regression guard** (spec *Other modules' data is kept*). This test passes as soon as it is written: there is no cascade code to drive, and the test guards against a future cascade. Create `tests/web/settings/delete-project-data.test.ts` with `test("deleting a project keeps changes and usage", …)`, using the `wireApp`-from-fakes setup of `"Usage from fakes"` in `wire.test.ts`. Steps: `AppSettingsToken.ensure("/home/u")`, add project `acme/api`, `ChangesToken.create(...)` a change for it (input shape as in `fixture.remote.ts` `addBoardChange`), and `UsageToken.record(usageRecord({ projectId }))`. A not-started change stands in for the spec's "closed change": neither is a holder, and the property under test is that no row is deleted. Call `deleteProject({ projects, holders: app.resolve(ProjectHoldersToken) }, id)`; it is ok. Then `ChangesToken.get(changeId)` is ok and `UsageToken.list({ projectId })` has length 1.
- [ ] **Step 7: Run** `bun run check`. Expected: every step passes, including the `ui-settings-library` request-count e2e left unchanged.
- [ ] **Step 8: Commit** `feat(settings): delete a project from the maintenance section`.

---

## Task 3: User journeys — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `tests/journeys/project-delete.journey.ts`
- Create: new files under `.e2e/cache/`

**Interfaces:** Consumes the UI from Task 2 and `seedSettings` and `resetFixture` from `tests/journeys/support/seed.ts`. Produces no API.

- [ ] **Step 1: Write the journeys.** Copy the structure of `settings-project.journey.ts`: `beforeEach` with `app.open("/")`, `resetFixture` and `seedSettings(browser)` returning `{ projectId, heldProjectId }`. Actions use only `agent.act`; checks use only `expect`.
  - `"Delete project action / Confirmation names the repository"`: open the settings of `projectId`, then `agent.act("In the Maintenance section click Delete project")`. Expect `screen.getByRole("alert")` to have the text `Delete acme/settings-a? The clone folder /home/u/ls_projects/acme/settings-a stays on disk.`
  - `"Delete project action / Cancel keeps the project"`: act "click Delete project, then click Cancel". Expect the alert to have count 0 and `expect(browser).toHaveURL(`/projects/${projectId}/settings`)`, as in `settings-areas.journey.ts`. Then `app.open("/")` and expect the text `github.com/acme/settings-a`.
  - `"Deleting a project / Deleted project leaves the list"`: act "click Delete project, then click Confirm delete". Expect the URL path to be `/`, the text `github.com/acme/settings-held` to be visible, and `github.com/acme/settings-a` to have count 0.
  - `"Work in progress blocks the delete / Held project cannot be deleted"`: open the settings of `heldProjectId` with no action, and check with `expect` only: the `Delete project` button is disabled and the Maintenance section contains `The project cannot be deleted while work is in progress.` and `change: Rate limit`. The scenario's user action is opening the page, which `app.open` does, as in other journeys.
- [ ] **Step 2: Run** `bun run test` (repository test `journeys.test.ts`). Expected: PASS, because the titles match the active change's scenarios.
- [ ] **Step 3: Record** with `E2E_MODEL_*` exported: `bun run test:journeys --workers 1 tests/journeys/project-delete.journey.ts`. Expected: 4 passed, with new files in `.e2e/cache/`.
- [ ] **Step 4: Replay** with `bun run test:journeys:replay`. Expected: every journey passes, with no `REPLAY_STALE` and no model call.
- [ ] **Step 5: Commit** `test(journeys): project delete journeys with recorded cache`, including the `.e2e/cache/` entries.

---

## Scenario → test

- Delete project action / Confirmation names the repository → journey `tests/journeys/project-delete.journey.ts` "Delete project action / Confirmation names the repository"
- Delete project action / Cancel keeps the project → journey "Delete project action / Cancel keeps the project"
- Deleting a project / Deleted project leaves the list → journey "Deleting a project / Deleted project leaves the list"; `delete-project.test.ts` "removes a project without holders"
- Deleting a project / List refreshed in the same request → `tests/e2e/settings.e2e.ts` "List refreshed in the same request"
- Deleting a project / Already deleted project → `tests/e2e/settings.e2e.ts` "Already deleted project"; `delete-project.test.ts` "deleting twice publishes one event"
- Work in progress blocks the delete / Held project cannot be deleted → journey "Work in progress blocks the delete / Held project cannot be deleted"; `wire.test.ts` "project holders merge the pack guard's holder sources"
- Server refuses a held delete / Server refuses a held project → `tests/e2e/settings.e2e.ts` "Server refuses a held project"; `delete-project.test.ts` "refuses while a change holds the project", "lists every holder, falling back to the id"
- Delete keeps files and other data / Clone folder survives → `delete-project.test.ts` "clone folder survives"
- Delete keeps files and other data / Other modules' data is kept → `delete-project-data.test.ts` "deleting a project keeps changes and usage"
- Delete keeps files and other data / Re-adding after delete → `delete-project.test.ts` "re-adding after delete gives a new id"
