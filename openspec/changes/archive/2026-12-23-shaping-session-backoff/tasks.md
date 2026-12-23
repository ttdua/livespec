## 1. Delay and budget of Shaping session replacements

Blocked by: none

- [x] 1.1 Domain rule `planReplacement` in `packages/session-pool/src/domain/replacement-budget.ts` (design D1 to D3), with table tests for the delays, the edges of both windows, the count and a missing `endedAt`
- [x] 1.2 `createDelayedRuns` in `packages/session-pool/src/server/delayed-runs.ts` (design D6): one armed run per key, `arm`, `cancel`, `dispose`, with tests
- [x] 1.3 `createShapingSessions` takes `clock` and `timers`, applies the rule after the failure cap, schedules, cancels on `close` and gains `dispose` (design D4, D5, D7, D8); existing tests move past the delay; one test per scenario of the `session-pool` delta
- [x] 1.4 Composition: optional `shapingSessionTimers` adapter (design D9), clock and timers passed in `wire-shaping-sessions.ts`, `dispose` called with the subscriptions' release; one test per changed or new scenario of the `composition-root` delta
- [x] 1.5 `task check` passes
