# @livespec/durable-docs

Durable docs for the livespec workbench: versioned records, per-change draft deltas, validation, deterministic rendering and spec locks. `domain/` is pure; reference id formats live in `@livespec/durable-docs/references` (no runtime import, safe for client code); the references projector's item source (`docItemSource`) and `scenarioReferenceId` live in `@livespec/durable-docs/server`; test builders live in `@livespec/durable-docs/testing`.
