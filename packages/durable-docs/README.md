# @livespec/durable-docs

Durable docs for the livespec workbench: versioned records, per-change draft deltas, validation, deterministic rendering and spec locks. `domain/` is pure; reference id formats live in `@livespec/durable-docs/references` (no runtime import, safe for client code); the references projector's item source (`docItemSource`) and `scenarioReferenceId` live in `@livespec/durable-docs/server`; test builders live in `@livespec/durable-docs/testing`.

## Drafts and written content

`DurableDocs.draft` reads a change's draft delta with its revision, which every accepted write and every apply or discard of a written delta raises. `writeDeltaInUnit` and `hasDeltaInUnit` write and read a delta inside a caller's unit, under the rules of `writeDelta`. `@livespec/durable-docs/content` exports strict schemas of the written content of each kind and reaches no storage.

## Closing a delta in a caller's transaction

`applyDeltaInUnit` and `discardDeltaInUnit` apply or discard a change's delta inside a `transact` unit of `@livespec/store` whose database includes the docs tables, so the caller's writes and the docs commit together. They follow the same rules as `DurableDocs.applyOnMerge` and `discard`, use only the given unit and record their events on it. The caller publishes the unit's events after commit; the operations do not log.
