## Design Summary

`traced` and `publishAfterCommit` are application-layer helpers that every module copies into its own `server/` folder today. There are three identical copies of `traced` (`projects`, `inputs`, `model-pools`) and two of `publishAfterCommit` (`projects`, `inputs`); only `projects` has a test for `publishAfterCommit`. A fix to one copy does not reach the others, and each new module that records domain events in `transact` and publishes them after commit needs the same pair (issue #88).

The change keeps one implementation of each helper, with tests, in a new `app` entry of `@livespec/contracts` (`@livespec/contracts/app`). `projects`, `inputs` and `model-pools` import from it and delete their local copies. Behaviour does not change:

- `traced` runs the work in a span and records a refused `Result` as `error.code`; a successful result sets no error attribute.
- `publishAfterCommit` publishes committed events; a publish failure and each handler failure are logged as warnings and never thrown; an empty event list publishes nothing.

Existing requirements involved (`openspec/specs/domain-contracts/spec.md`):

- Purpose: the package holds the shared kernel, ports, events, fakes and contract suites. The change widens it to include application helpers built only on those ports. This alters the Purpose.
- "No runtime dependency": still met; the helpers import only package types. The new entry joins the root, `fakes` and `system` entries that must not import `bun:test`, so this requirement is modified.
- "Infrastructure-free contracts": still met unchanged; the helpers import only package modules and read no clock, randomness or Bun API.

## Alternatives Considered

### Alternative A: `@livespec/store`, next to `transact`
- **Approach**: export both helpers from `@livespec/store`.
- **Pros**: `publishAfterCommit` sits next to the transaction whose events it publishes; no change to `domain-contracts`.
- **Cons**: `store` is infrastructure; putting application-layer orchestration there inverts the layer roles. `traced` has nothing to do with persistence. `publishAfterCommit` never touches the database.
- **Why not chosen**: wrong layer for both helpers.

### Alternative B: new package `@livespec/app-kit`
- **Approach**: a new workspace package holding the helpers.
- **Pros**: clearest boundary; `contracts` stays exactly as specified.
- **Cons**: a new package, capability spec and dependency in three modules for about 40 lines; a "kit" name carries no domain concept.
- **Why not chosen**: cost out of proportion to the content.

### Alternative C: export from the `contracts` root or `system` entry
- **Approach**: add the helpers to an existing entry.
- **Pros**: no new entry.
- **Cons**: the root is what `domain/` code imports, so domain code could reach tracing and logging helpers; `system` holds real adapters (clock, id generator, in-process bus), and the helpers are not adapters.
- **Why not chosen**: blurs the domain/application boundary or mislabels the helpers.

## Agreed Approach

A new `@livespec/contracts/app` entry (Alternative chosen over A, B and C). The helpers depend only on ports and kernel types the package already defines, so the dependency direction stays inward (application helpers → ports), the package keeps no runtime dependency, and a separate entry keeps them out of the root that domain code imports.

## Key Decisions

- Home: `@livespec/contracts/app`, exporting exactly `traced` and `publishAfterCommit`; not re-exported from the root.
- Scope includes `model-pools`, whose `traced` copy the issue did not list.
- Signatures and behaviour stay as they are today; callers change only their import.
- Tests move with the helpers: refusal sets `error.code`, success sets none; publish failure and handler failures are logged, not thrown; empty events publish nothing.

## Open Questions

- `durable-docs` and `references` call `tracer.span` directly without `error.code` on refusals; whether they adopt `traced` is out of scope (issue #88).
- `publishAfterCommit` is in-process, after-commit publishing, which only suits reactions that may be lost. Whether any current subscriber needs outbox delivery instead is out of scope.
