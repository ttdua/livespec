# Holder Check Race Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** The pack switch and the project delete refuse when a holder appears at any moment before they write.

**Architecture:** `@livespec/projects` declares a port that opens the transaction and hands the command guards bound to it. The composition root implements the port on the whole app database, with holder sources and the pack guard reading through that transaction. `remove` checks holders, `discard` does not.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, SvelteKit remote functions, `bun:test`.

## Global Constraints

- No new dependency, schema or migration. `packages/projects` never imports changes, shapings or packs.
- Inside a transaction, read and write only through the unit's `trx`. Any other store access deadlocks and shows up as a test timeout.
- No type assertion, lint suppression or explanatory comment in production code; JSDoc states the contract only.
- User-visible messages and codes stay as they are.
- Tests live in `packages/<name>/tests/` and `tests/web/`, never under `src/`.
- TDD: run each new test and see it fail for the stated reason before implementing.

## Review Focus

- The adapter reads through the outer store and deadlocks → the race tests run the real wiring on SQLite (Task 1, step 1).
- The page and the refusal disagree about what a holder is → after a refusal, the packs list names the same holder (Task 1, step 1).
- A stale version or an unknown project reaches the pack guard → `settings-conflict` or `project-not-found`, and the guard is not called (Task 1, step 4).
- A failed clone of a project that already has a Shaping leaves the project behind → it is removed (Task 1, step 8).
- The project disappears between the refusal and the page read → `gone`, never a 404 (Task 2, step 1).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ProjectGuards` | new | `{ holders(projectId: ProjectId): Promise<readonly Holder[]>; readonly pack: WorkflowPackGuard }` | yes (`@livespec/projects`) |
| `GuardedProjectUnits` | new | `{ transact<T>(work: (unit: SettingsUnit, guards: ProjectGuards) => Promise<T>): Promise<TransactResult<T, DomainEvent>> }` | yes |
| `SettingsUnit` | modified (moved, now exported) | declared in `server/ports.ts`, re-exported from `server/deps.ts`; same shape | yes |
| `WorkflowPackGuard` | modified | same shape; called inside the unit that stores the settings | yes |
| `AppSettingsDeps` | modified | `{ db; repos; clock; ids; bus; logger; tracer }`, each as in `ProjectServiceDeps` today | yes |
| `ProjectServiceDeps` | modified | `AppSettingsDeps & { readonly guarded: GuardedProjectUnits; readonly modelGuard?: OrchestratorModelGuard }`; `packGuard` removed | yes |
| `ProjectService.remove` | modified | `(id: ProjectId) => Async<Project, "project-held" \| "project-not-found">` | yes |
| `ProjectService.discard` | new | `(id: ProjectId) => Async<Project, "project-not-found">`; span `projects.discard` | yes |
| `projectHeld` | new | `(holders: readonly Holder[]) => DomainError<"project-held">` in `domain/project.ts`; `details: { holders }` | yes |
| `fakeProjectUnits` | new | `(db: Kysely<OutboxTables & ProjectsTables>, clock: Clock, guards?: Partial<ProjectGuards>) => GuardedProjectUnits`; a real transaction; without guards there is no holder and every pack passes | test entry (`@livespec/projects/fakes`) |
| `holderSourcesOf` | new | `(repos: { changes: ChangeRepository; shapings: ShapingRepository }, extra: readonly HolderSource[]) => readonly HolderSource[]` | no |
| `guardedProjectUnitsOf` | new | `(deps: { store: Store; clock: Clock; extraSources: readonly HolderSource[] }) => GuardedProjectUnits` | no |
| `CloneJobDeps.projects` | modified | `Pick<ProjectService, "discard">` | no |
| `DeleteProjectOutcome` | new | `Readonly<{ kind: "gone" }> \| Readonly<{ kind: "refused"; error: DomainError<"project-held">; view: ProjectSettingsView }>` | no |
| `deleteProjectOutcome` | new, replaces `deleteProject` in `server/delete-project.ts` | `(deps: { projects: Pick<ProjectService, "remove">; view: () => Async<ProjectSettingsView, "project-not-found"> }, id: ProjectId) => Promise<DeleteProjectOutcome>` | no |
| `ProjectHolders`, `DeleteProjectDeps`, `ProjectHoldersToken` | removed | — | no |

---

## Task 1: Holder check inside the writing unit — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/composition/guarded-projects.ts`, `packages/projects/tests/fakes/units.ts`, `tests/web/composition/support/before-transaction.ts`, `tests/web/composition/guarded-projects.test.ts`
- Modify: `packages/projects/src/domain/project.ts`, `packages/projects/src/server/ports.ts`, `packages/projects/src/server/deps.ts`, `packages/projects/src/server/guard.ts`, `packages/projects/src/server/project-service.ts`, `packages/projects/src/server/app-settings-service.ts`, `packages/projects/src/index.ts`
- Modify: `packages/projects/tests/fakes/index.ts`, `packages/projects/tests/domain/project.test.ts`, `packages/projects/tests/server/test-support.ts`, `packages/projects/tests/server/project-service.test.ts`
- Modify (doc comments): `packages/packs/src/server/ports.ts`, `packages/packs/src/server/workflow-pack-guard.ts`, `packages/changes/src/server/holder-source.ts`, `packages/shapings/src/server/holder-source.ts`
- Modify: `apps/web/src/lib/server/composition/wire.ts`, `apps/web/src/lib/features/projects/server/run-clone-job.ts`, `apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts`
- Modify (tests that build the service or fake `remove`): `tests/web/projects/support.ts`, `tests/web/projects/clone-http.test.ts`, `tests/web/projects/add-project.test.ts`, `tests/web/live/idle-stream.test.ts`, `tests/web/dev-fixture/seed-options.test.ts`, `tests/web/settings/delete-project.test.ts`

**Interfaces:** Produces every public contract above, `holderSourcesOf` and `guardedProjectUnitsOf`. The settings feature's `deleteProject` and `ProjectHoldersToken` stay until Task 2.

- [ ] **Step 1 (race tests):** Add the helper. A throwaway version of it reproduced both races and type-checked:

  ```ts
  /** Runs `hook` just before the next transaction of `db` begins; later ones are untouched. */
  export function beforeNextTransaction(db: Store, hook: () => Promise<void>): void {
    const open = db.transaction.bind(db);
    db.transaction = () => {
      db.transaction = open;
      const builder = open();
      const execute = builder.execute.bind(builder);
      builder.execute = async (work) => {
        await hook();
        return execute(work);
      };
      return builder;
    };
  }
  ```

  In `guarded-projects.test.ts`, use `setup` from `support/app-setup.ts` and install a second pack `other` as the "open Shaping holds the project's pack" test of `wire.test.ts` does. One table-driven test per row; the hook commits the holder. For a change, create it before the command and call `start` in the hook.

  | Command | Holder from the hook | Expected code |
  |---|---|---|
  | `projects.remove(id)` | `changes.start(changeId, "user")` | `project-held` |
  | `projects.remove(id)` | `shapings.open({ projectId, title: "Cap", sources: [issueSource] }, "application")` | `project-held` |
  | `projects.changeSettings(id, 1, { workflowPack: "other" })` | the same change start | `pack-switch-refused` |
  | the same switch | the same Shaping open | `pack-switch-refused` |

  Each row asserts: `error.details.holders` holds exactly the new item's kind and id; `packs.list(id).holders` equals `error.details.holders`; the project is still listed at settings version 1 with pack `agent-skills` and one history entry; no `project.removed` or `project.settings-changed` event was published.
- [ ] **Step 2:** Run `bun test tests/web/composition/guarded-projects.test.ts` → all four FAIL because the command succeeds.
- [ ] **Step 3 (port and fake):** Move `SettingsUnit` to `ports.ts` and add `ProjectGuards` and `GuardedProjectUnits` there. The doc comment of `transact` states that the guards read through the unit's transaction and that `work` must use only `unit` and `guards`. Split the deps types. `app-settings-service.ts` imports `AppSettingsDeps` and still exports it. Export the new types from `index.ts`. Write `fakeProjectUnits` and export it from the fakes entry. `setupServices` takes `packGuard?` and `holders?: ProjectGuards["holders"]` and passes them to the fake. Pass `guarded: fakeProjectUnits(db, clock)` in the four `tests/web` files that build the service.
- [ ] **Step 4 (package tests):** In `project-service.test.ts`:
  - "a held project is not removed": holders `[{ kind: "change", id: "c1", title: "Rate limit" }, { kind: "shaping", id: "s1" }]` → code `project-held`, message `The project cannot be deleted while work is in progress: change Rate limit, shaping s1`, `details.holders` equal to them; the project and its one history entry are still stored; `s.bus.published` has length 1 (the add).
  - "a missing project with a holder is not found": the same holders for the id `nope` → `project-not-found`.
  - "a held project is discarded": the same holders → `discard` succeeds; `list()` is `[]`; `history(p.id)` gives `project-not-found`; one `project.removed` event.
  - "discarding an unknown project publishes nothing" → `project-not-found`, no event.
  - "discard is traced": the only span is `{ name: "projects.discard", attributes: { "project.id": p.id } }`.
  - "the pack guard is not asked for a stale version or an unknown project": a counting guard is called 0 times; codes `settings-conflict` and `project-not-found`.
  - "a stale version wins over the model guard" and "an unknown project wins over the model guard": a `modelGuard` that refuses every change → `settings-conflict`, `project-not-found`.

  In `project.test.ts`: `projectHeld` builds the message above and falls back to the id without a title.

  Run `bun test packages/projects`. FAIL for missing behaviour: the held test and the three discard tests. FAIL until step 5, because the guard now reaches the service only through the fake: the existing "pack switch guard" refusals and "pack refusal wins over the model guard". PASS from the start, as regression guards: the missing project with a holder, the guard that is not asked, and the two model guard order tests.
- [ ] **Step 5 (service):**
  - `removeProject` runs through `deps.guarded.transact`: not found, then `guards.holders(id)`, then `projectHeld`, then the removal. `discardProject` runs through `transact(deps.db, deps.clock, …)`, because it needs no guard. Both call one private helper for the lookup result's removal and `project.removed` event.
  - `changeSettings` keeps `guardModelSwitch` before the unit, holding its refusal, and runs through `deps.guarded.transact`: not found; `changeProjectSettings` (version conflict); return the project when unchanged; when `patch.value.workflowPack` is set and differs from the current pack, return a refusal of `guards.pack.check`; return the held model refusal; save.
  - Delete `guardPackSwitch`.
- [ ] **Step 6 (adapter):** In `guarded-projects.ts`, implement `holderSourcesOf` and `guardedProjectUnitsOf`. The app transaction does not type-check as an argument of the module repositories, so read each through a helper typed with the module's own unit, as `changeIn` in `requests-adapters.ts` does: `(unit: ChangeUnit) => sqliteChangeRepositories(unit.trx)`, `(unit: ShapingUnit) => sqliteShapingRepositories(unit.trx)`, `(unit: UnitOfWork<PacksTables, DomainEvent>) => sqlitePacksRepository(unit.trx)`. `guards.holders` merges the sources in order; `guards.pack` is `createWorkflowPackGuard` over the same sources. In `wire.ts`, build the packs list's `holderSources` with `holderSourcesOf` over the outer store and pass `guarded` to `createProjectService` instead of `packGuard`.
- [ ] **Step 7:** Run `bun test packages/projects tests/web/composition/guarded-projects.test.ts tests/web/composition/wire.test.ts` → PASS, including "a stale version conflicts before the guard" and "Started change holds the project's pack".
- [ ] **Step 8 (callers):** In `guarded-projects.test.ts` add "a failed clone removes a held project": open a Shaping, run `runCloneJob` with the wired `ProjectsToken`, a token source that fails with `unauthorized` (`tokens(...)` from `tests/web/projects/support.ts`) and the stored project → the project list is empty and the job's outcome is `{ failed: "unauthorized" }`. Run it → FAIL, project still listed. Then change `CloneJobDeps` and the call in `run-clone-job.ts`, `removable()` in `tests/web/projects/support.ts` and the fake in `clone-http.test.ts` to `discard` → PASS. Switch `fixture-reset.ts` too. The dev command `chatRemoveProject` keeps `remove`, because it stands for the delete in the settings.
- [ ] **Step 9 (doc comments):** `WorkflowPackGuard`: called inside the unit that stores the settings, must read only through that unit's transaction. `OrchestratorModelGuard`: called outside any unit; drop "like the pack guard". `guardModelSwitch`: state its own skip conditions (missing project, stale version, unchanged model) instead of pointing to `guardPackSwitch`. `HolderSource` and the two sources: read through the repository they are given; pass one bound to the unit when the answer guards a write. `AppAdapters.holderSources` in `wire.ts`: read inside transactions, so a source must not query the store.
- [ ] **Step 10:** Run `bun test packages/projects packages/packs packages/changes packages/shapings tests/web tests/repo` and `task lint` → PASS. `rg -n "packGuard" apps/web/src packages/projects/src` finds nothing. Commit `fix(projects): check holders inside the pack switch and delete units (#216)`.

---

## Task 2: Delete form outcome — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `apps/web/src/lib/features/settings/server/delete-project.ts`, `apps/web/src/lib/features/settings/remote/project-settings.remote.ts`, `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`
- Modify: `tests/web/settings/delete-project.test.ts`, `tests/web/settings/delete-project-data.test.ts`, `tests/web/composition/wire.test.ts`

**Interfaces:** Consumes `ProjectService.remove`, `projectHeld`, `fakeProjectUnits`. Produces `deleteProjectOutcome`.

- [ ] **Step 1:** Rewrite `delete-project.test.ts` around `deleteProjectOutcome`, with a stub `remove` and a `view` that counts its calls:
  - "a removed project is gone": `{ kind: "gone" }`, `view` not called.
  - "an already deleted project is gone": `remove` gives `project-not-found` → `{ kind: "gone" }`, `view` not called.
  - "a held project is refused with a fresh page": `remove` gives `projectHeld([{ kind: "change", id: "c1", title: "Rate limit" }])` → `kind` `refused`, `error.message` `The project cannot be deleted while work is in progress: change Rate limit`, and the `view` object returned by the stub.
  - "a project gone after a refusal is gone": the same refusal, `view` gives `project-not-found` → `{ kind: "gone" }`.

  Keep these existing tests in the file, calling `projects.remove` on the real service: "deleting twice publishes one event", "clone folder survives", "re-adding after delete gives a new id". Drop "removes a project without holders" and the held, holder-list and unknown-project tests, which the package tests cover, and the `InMemoryHolderSource` of `setup`.
- [ ] **Step 2:** Run `bun test tests/web/settings/delete-project.test.ts` → FAIL, `deleteProjectOutcome` is not exported.
- [ ] **Step 3:** Implement `deleteProjectOutcome`. Checking `result.error.code` narrows only the code, not the error object, so build the refusal as `{ ...result.error, code: result.error.code }`. In the remote form: on `gone`, `void getProjects().refresh()` and `redirect(303, "/")`; on `refused`, `getProjectSettings(projectId).set(outcome.view)` and `invalidFromDomain(outcome.error)`.
- [ ] **Step 4:** Remove `ProjectHoldersToken` from `tokens.ts` and `wire.ts`, and `ProjectHolders`. `delete-project-data.test.ts` calls `projects.remove(projectId)`. In `wire.test.ts`, "project holders merge the pack guard's holder sources" becomes "a holder source of the wiring refuses the removal": ensure app settings, add a project, add `{ kind: "shaping", id: "s1", title: "Spike" }` for it → `remove` gives `project-held` with exactly that holder.
- [ ] **Step 5:** Run `bun test tests/web tests/repo` and `task lint` → PASS. `rg -n "ProjectHolders" apps tests packages` finds nothing. Commit `refactor(web): decide the delete form's outcome in a tested function (#216)`.

---

## Task 3: Docs and full gate — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2

**Files:**
- Modify: `docs/design/workbench/30-platform.md`

- [ ] **Step 1:** Edit §7:
  - R2's trigger cell: add that it is met for holders, because the orchestrator opens Shapings when it routes a message.
  - R3: add `GuardedProjectUnits` to the ports that open the transaction.
  - Status table: "Holder check of pack switch and project delete | R2 | follows" moves to the followed rows, and the empty "Deferred until triggered" heading goes. Under "Wrong data or wasted cost: fix first" add "Project check of change Start and Shaping open (`changes`, `shapings`) | R2 | read before the unit: to fix (#325)".
- [ ] **Step 2:** Run `task check` → PASS.
- [ ] **Step 3:** With `CHROME_HEADLESS_SHELL_PATH` set to the pinned binary and a free `LIVESPEC_E2E_PORT`, run `task e2e:playwright` → PASS, in particular "Server refuses a held project", "Already deleted project" and "Project removed while the chat is open". Run `task e2e:journeys:replay` → PASS without a new cache entry. If the binary is not available, record both as not verified; do not report them as passed.
- [ ] **Step 4:** Commit `docs(design): the holder check follows rule R2 (#216)`.

---

## Scenario → test

`G` is `tests/web/composition/guarded-projects.test.ts`; `P` is `packages/projects/tests/server/project-service.test.ts`; `D` is `tests/web/settings/delete-project.test.ts`.

`project-settings`, Changing project settings
- Mode change emits an event; Unchanged values store nothing; Unknown project is refused → `P`, "mode change emits an event", "unchanged values store nothing", "unknown project / is refused" (existing)
- Pack switch is refused while a holder exists; Pack switch without holders is stored; Other settings are not guarded; Uninstalled pack is refused; Unchanged pack is not guarded; Version conflict wins over the guard → `P`, "pack switch guard" (existing)
- Holder that appears before the write refuses the switch → `G`, row 4

`project-settings`, Removing a project
- Removed project is gone; Repository can be added again after removal; Unknown project; Removal is traced; Removal leaves the clone folder alone → `P`, "remove" (existing)
- Held project is not removed → `P`, "a held project is not removed"
- Holder that appears before the removal refuses it → `G`, row 2
- Missing project with a holder → `P`, "a missing project with a holder is not found"

`project-settings`, Orchestrator model guard
- All its scenarios → `P`, the orchestrator model guard tests (existing)

`project-settings`, Discarding a project
- Held project is discarded → `P`, "a held project is discarded"
- Unknown project is not discarded → `P`, "discarding an unknown project publishes nothing"
- Discard is traced → `P`, "discard is traced"

`workflow-packs`, Pack switch guard
- Switch is refused while a holder exists → `wire.test.ts`, "Started change holds the project's pack" (existing)
- Switch is allowed without holders; Several holders are all named; Uninstalled pack is refused → `packages/packs/tests/server/workflow-pack-guard.test.ts` (existing)
- Guard sees the state of the unit that writes → `G`, row 3

`project-delete`
- Held project cannot be deleted → `tests/journeys/project-delete.journey.ts` (existing)
- Work that starts during the delete keeps the project → `G`, row 1
- Server refuses a held project → `tests/e2e/settings.e2e.ts`, same name (existing), and `P`, "a held project is not removed"
- Project gone after a refusal → `D`, "a project gone after a refusal is gone"

`ui-connections-projects`
- Wrong token; Removal failure is logged → `tests/web/projects/run-clone-job.test.ts` (existing)
- Existing clone is reused → `run-clone-job.test.ts`, "Reuse ends without events" (existing)
- Retry after a failure → `P`, "repository can be added again after removal" (existing)
- Held project is still removed after a failed clone → `G`, "a failed clone removes a held project"
