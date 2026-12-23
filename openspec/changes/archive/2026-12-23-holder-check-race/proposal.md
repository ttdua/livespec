## Why

Switching a project's workflow pack and deleting a project both check for work in progress first and write later. Work that starts in between is missed: the pack changes under running work, or a project with work in progress is deleted. The orchestrator now opens Shapings on its own, so this no longer needs two user actions at the same moment. Both races reproduce on the current code. The check has to be part of the write (issue #216).

## What Changes

**Pack switch**
- From: holders are read before the unit of work that stores the settings.
- To: holders are read inside that unit, after the version check.
- Reason: a holder that appears in between was missed.
- Impact: same codes, messages and order of refusals. The guard's contract for its implementer changes.

**Project delete**
- From: the settings page checks holders, then calls `ProjectService.remove`, which checks nothing.
- To: `ProjectService.remove` checks holders in the unit that removes the project and refuses with `project-held`.
- Reason: the same race, and the rule now holds for every caller.
- Impact: `remove` has a new refusal. A project that no longer exists answers `project-not-found` even if a holder still names it; before, it answered `project-held`.

**Removal without a holder check**
- New operation `ProjectService.discard`, used by the clone-failure cleanup and the development fixture reset.

**Delete form**
- What the form does after each result is decided in a function that is tested without a request. If the project is gone after a refusal, the project list is now refreshed as well as redirecting to `/`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-settings`: the pack guard runs inside the unit that stores the settings; removing a project refuses a held project; new requirement *Discarding a project*; the place of a model refusal in the order is stated.
- `workflow-packs`: the pack switch guard and the holder sources read through the writing unit's transaction.
- `project-delete`: the holder check is part of the removal; the case of a project gone after a refusal is specified.
- `ui-connections-projects`: the clone-failure cleanup uses `discard`.

## Impact

- `packages/projects`: service, guard types and dependencies. The guards are now required, so every place that builds the service passes them.
- `packages/packs`, `packages/changes`, `packages/shapings`: doc comments of the guard and the holder sources only.
- `apps/web`: composition (a new adapter; `ProjectHoldersToken` goes), the delete form, the clone job and the fixture reset.
- `docs/design/workbench/30-platform.md` §7.
- No new dependency, database migration, UI change or journey.
- Out of scope: change Start and Shaping open reading the project before their own unit (#325).
