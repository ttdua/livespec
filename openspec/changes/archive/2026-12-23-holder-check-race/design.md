## Context

`brainstorm.md` holds the agreed behaviour. This document covers how to build it.

Constraints found in the code:

- The store has one SQLite connection. A read through the outer store inside a transaction deadlocks, so today's guard, built on the outer store, cannot simply be called inside the unit.
- `@livespec/projects` cannot name the tables of changes, Shapings or packs, and type assertions are banned in production code.
- Transactions begin as `BEGIN IMMEDIATE`. Once the unit has begun, no other writer can commit a holder before it ends.

Both races were reproduced on the current code with a throwaway test on the real wiring: a Shaping opened just before the write transaction does not stop the delete or the pack switch.

## Goals / Non-Goals

**Goals:**
- One transaction per command that reads the holders and writes.
- No way to build the project service without the holder check.

**Non-Goals:**
- Checking the project inside change Start and Shaping open (#325).
- Moving the orchestrator model check into the unit. It guards no holder, and its source is the model pools service.

## Decisions

### D1. The composition root opens the transaction and hands over bound guards (public)

`@livespec/projects` declares the port `GuardedProjectUnits`: `transact(work)` runs `work(unit, guards)`, where `guards` holds the holder reader and the pack guard, both bound to that transaction. The adapter in `apps/web` opens the transaction on the whole app database. `StuckRequests` and `UnitRequests` have the same shape.

- **Alternative: a type parameter for the app database** on the service. It would spread to every project command and to the app settings service.
- **Alternative: pass the unit to the guard.** It does not type-check without an assertion, because the unit only knows the projects tables.

A throwaway adapter with this shape passed `svelte-check` and lint without an assertion.

### D2. The guards are a required dependency (public)

`packGuard` is optional today. If the new port were optional too, a wiring mistake would silently turn the delete check off. `ProjectServiceDeps` therefore requires `guarded`. `AppSettingsDeps`, an alias of it today, becomes the smaller base type, because app settings need no guard. Tests use the fake `fakeProjectUnits`, which runs a real transaction and accepts everything unless told otherwise.

### D3. `remove` refuses, `discard` does not (public)

The safe operation keeps the known name, so a caller that does not think about holders gets the check. Two operations also avoid a boolean parameter that turns a business rule off. Both share one private helper for the removal and its event.

The refusal message moves unchanged from the web feature to a domain function next to `projectRemoved`, because the service now produces it.

### D4. Order of refusals

Inside the unit: missing project, version conflict, pack refusal, model refusal, then the write. The model guard is still asked outside, before the unit, because it reads through another service. Its refusal is kept and returned at its place in the order. A model guard that throws now also fails a switch that the pack guard would have refused.

### D5. One list of holder sources

A helper in the new adapter file builds the list (changes, Shapings, then the sources passed to the wiring) from a changes and a Shapings repository. The guards use it with repositories on the transaction, the packs list with repositories on the outer store. The settings page and the refusal therefore cannot disagree about what a holder is.

### D6. The delete form's outcome is a function without a request

`deleteProjectOutcome` removes the project, reads the page again after a refusal, and returns `gone` or `refused` with the page. The remote form only maps the outcome to a refresh and redirect, or to a form error.

### D7. The race is tested where it happens

A test helper runs a hook just before the store's next transaction begins. That is after every read outside the unit and before the write. The tests use the real wiring on SQLite with a real started change and a real Shaping, for both commands.

## Risks / Trade-offs

- [A holder source passed to the wiring that reads the outer store would deadlock] → The doc comment of the wiring option states it. The only such sources, the development fixture and test fakes, are in memory.
- [The unit now also reads changes and Shapings, so it holds the write lock slightly longer] → These are the same small reads as today, and only for a delete or a pack switch.
- [The very long `composition-root` requirement still says that the pack switch guard is passed to the project service] → Left unchanged: the project service still receives the guard, now through the port, and replacing that requirement would conflict with parallel changes.
- [Until #325 is done, work can still start on a project deleted a moment earlier] → Listed as "to fix (#325)" in `30-platform.md` §7.
