## MODIFIED Requirements

### Requirement: Package import boundaries
Files under `packages/orchestrator/src/domain/` MUST import nothing but `@livespec/contracts`, the root entry of `@livespec/references` and relative paths and MUST NOT read a clock, randomness or the environment. Only files under `packages/orchestrator/src/runtime/` and `packages/orchestrator/tests/` MAY import a `@earendil-works/*` package.

#### Scenario: Guard holds
- **WHEN** the repository guard scans `packages/orchestrator/src/`
- **THEN** no file under `packages/orchestrator/src/` outside `src/runtime/` imports a `@earendil-works/*` package, and no file under `src/domain/` imports anything but `@livespec/contracts`, `@livespec/references` and relative paths or uses `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`
