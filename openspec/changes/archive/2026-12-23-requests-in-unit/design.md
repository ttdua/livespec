## Context

`brainstorm.md` holds the agreed behaviour. This document covers how to build it.

Constraints found in the code:

- The store has one SQLite connection. Any read or write through the outer `db` inside a transaction deadlocks, including evidence resolution and `RequestsService.open`.
- `changes` and `units` must not import `requests` (package guards). They reach it through the ports `StuckRequests` and `UnitRequests`, whose adapters live in the composition root.
- A unit typed with the changes tables cannot be passed where the requests tables are needed, and type assertions are banned in production code.
- `runCommand` (`changes`) and `commit` (`units`) return a refusal as a value, so the transaction still commits. Anything opened before a refusal would stay.

## Goals / Non-Goals

**Goals:**
- One transaction per command that opens a request, without a new package dependency or a type assertion.
- One write path per package, so no command can bypass it.

**Non-Goals:**
- Making `ChangesServiceDeps` or `UnitsServiceDeps` generic over the app database.
- Changing `reviews` (#303), or updating §7 rows whose issues were merged elsewhere.

## Decisions

### D1. The adapter opens the transaction and hands the command a bound opener

The ports get `transact(work)`. The composition adapter opens the transaction on the whole app database and calls `work(uow, opener)`; the opener writes through that same transaction. `runCommand` and `commit` run every command through it, so each package keeps one path.

- **Alternative: pass the unit to the port** (`raise(unit, req)`). It does not type-check without an assertion, because the unit only knows the caller's tables.
- **Alternative: generic deps**, as `shapings` does with `dbOf` and `unitOf`. It works, but the type parameter would spread to every function of `changes` and `units` that takes `deps`.

A throwaway adapter with this shape for both ports passed `svelte-check` and lint without an assertion.

### D2. `requests` exports `openInUnit` and `raiseIterationStuckInUnit` (public)

They live in `packages/requests/src/server/in-unit.ts` and share the key check and insert with `open`. They record events on the caller's unit, and the caller publishes them after commit. They need only `repos`, `clock`, `ids` and `tracer`, so callers do not have to build the whole service.

A gate kind throws instead of returning a refusal: it is a programming error, and throwing rolls the caller back. #195 may want Shaping reviews opened this way and would have to relax this rule deliberately.

### D3. Evidence is read in the transaction, not resolved

`openInUnit` does not call the evidence resolver. The adapters cite only the subject change, read through the transaction, and the subject unit.

The command passes the plan version it is about to write as `planVersion`. Today the plan version rises after the request is opened, so the cited unit version is already out of date when the user first reads it. The command also passes `unitName`, so the adapter needs no units repository.

### D4. Refuse first, open second

A command opens its request only after every check has passed on the state reloaded in the transaction. For an amendment that is `checkAmendment`, then the opener, then `decideRequestAmendment` on the same facts. A refusal from the opener itself has written nothing.

### D5. The domain states that a unit needs a Stuck request

`UnitsDecision` gets an optional `stuck` field, which replaces the `raise-stuck` follow-up, because follow-ups run after commit. One helper, `withStuckRequest`, opens the request and puts its id on the unit in the same decision. The finish and the raise after a `unit-stuck` refusal both use it. The unused `open-amendment` follow-up is removed.

### D6. The raise after a refusal checks the unit again

`raiseMissingStuck` replaces `reraiseStuck`. Inside the transaction it derives the status again and does nothing when the unit is no longer stuck or already has a request. A failure is logged as `stuck-raise-failed`, and the `unit-stuck` refusal is still returned.

This path also covers two cases `brainstorm.md` does not name: a contract rewritten after a return to plan, and an approved edit of a done unit. Both void the green receipt of a unit whose budget is used.

### D7. Failures are tested at two levels

Package tests use fakes that run a real transaction and drop recorded requests on rollback. Composition tests run the real wiring on SQLite and force a failure with a trigger on the table of either side.

## Risks / Trade-offs

- [A finish now fails when its request cannot be opened, where it used to succeed with a warning] → The start receipt stays, so the unit is still `running` and the finish can be repeated; a merge already on the change branch is skipped.
- [The user abandons the change while the last round's `Verify` runs] → The adapter finds the change closed and the finish fails without a receipt, where it used to keep the receipt and log a warning. A repeated finish answers `change-closed`.
- [A future command opens a request and then refuses, committing the request] → D4 is written on the port's doc comment, and the refusal tests assert that nothing was opened.
- [`transact` on a request port is an unusual place for it] → D1 and §7 record the reason; the doc comment on each port states only its contract.
- [The `composition-root` spec says the units service uses "the requests service" for these requests] → Left unchanged: the statement names the owning module, and replacing that very long requirement would conflict with parallel changes.
