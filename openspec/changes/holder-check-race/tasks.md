## 1. Holder check inside the writing unit

Blocked by: none

- [x] 1.1 Failing race tests on the real wiring: a started change or an opened Shaping, committed just before the write transaction, refuses both the pack switch and the removal
- [x] 1.2 `GuardedProjectUnits` port, required in `ProjectServiceDeps`; `AppSettingsDeps` as the smaller base type; `fakeProjectUnits` in `@livespec/projects/fakes`, used by every test that builds the service
- [x] 1.3 `changeSettings` asks the pack guard inside the unit and keeps the order of refusals
- [x] 1.4 `remove` refuses a held project with `project-held`; `discard` removes without the check; package tests for both
- [x] 1.5 `guardedProjectUnitsOf` and `holderSourcesOf` in the composition root, used by the project service and the packs list
- [x] 1.6 The clone job and the fixture reset call `discard`, with a clone job test for a held project
- [x] 1.7 Doc comments of `WorkflowPackGuard`, `HolderSource`, both holder sources and the wiring's `holderSources` state that they are read inside the unit

## 2. Delete form outcome

Blocked by: 1

- [ ] 2.1 `deleteProjectOutcome` replaces `deleteProject` in the settings feature, with tests for removed, already gone, refused, and gone after a refusal
- [ ] 2.2 The `deleteProject` form maps the outcome; `ProjectHoldersToken` and `ProjectHolders` go
- [ ] 2.3 The tests of the old function move to the package or use `ProjectService.remove`

## 3. Docs and full gate

Blocked by: 1, 2

- [ ] 3.1 `docs/design/workbench/30-platform.md` §7: R2's trigger is met, the holder check follows R2, and #325 is listed as to fix
- [ ] 3.2 `task check` passes, and the Playwright settings, clone and chat checks pass
