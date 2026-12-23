# Shaping Session Backoff Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A Shaping session that keeps exiting is replaced after a growing delay, and at most 5 times in 30 minutes and 20 times in 24 hours.

**Architecture:** A pure domain rule reads the stored sessions and answers open, wait or spent. `createShapingSessions` applies it after the failure cap and holds at most one delayed run per Shaping. The composition root passes the clock and timers and disposes the service with its subscriptions.

**Tech Stack:** Bun, TypeScript, `bun:test`.

## Global Constraints

- At most 5 replacements in 30 minutes and 20 in 24 hours; delays 10 s, 30 s and 90 s; a session created exactly one window ago does not count toward it.
- No new dependency, migration, setting, type assertion or lint suppression.
- `domain/` reads no clock and imports only `@livespec/contracts` and other domain files (`tests/repo/session-pool-guard.test.ts`).
- Production code has no comments except JSDoc on declarations and members.
- Tests live in `packages/session-pool/tests/` and `tests/web/`. No real waiting for a delay: time moves only through `ManualClock.advance` and `manualTimers().tick`.
- Logs carry ids, counts and error names only.
- TDD: see each new test fail for the stated reason before implementing.

## Review Focus

- A clock set back after the session ended → the wait is at most the chosen delay (Step 1).
- A timer that fires a moment before the clock reaches the delay → it waits again for the rest and still opens one session (Step 5).
- A run armed again from inside a run that is firing → it is kept, not dropped with the fired one (Step 3).
- A Shaping approved while its replacement waits → nothing opens and no error is logged (Step 7).
- One Shaping's waiting replacement → does not delay or cancel another Shaping's (Step 5).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `PastSession` | new | `{ readonly generation: number \| null; readonly createdAt: Date; readonly endedAt: Date \| null }` | no |
| `ReplacementPlan` | new | `{ readonly kind: "open" } \| { readonly kind: "wait"; readonly ms: number } \| { readonly kind: "spent"; readonly count: number; readonly windowMs: number }` | no |
| `planReplacement` | new | `(past: readonly PastSession[], now: Date) => ReplacementPlan`; `past` in creation order; empty → `open` | no |
| `REPLACEMENT_LIMITS` | new | `[{ count: 5, windowMs: 1_800_000 }, { count: 20, windowMs: 86_400_000 }]`, checked in order | no |
| `REPLACEMENT_DELAYS_MS` | new | `[10_000, 30_000, 90_000]`, by the replacements in the first window | no |
| `DelayedRuns<K>` | new | `{ arm(key: K, ms: number, run: () => void): void; cancel(key: K): void; dispose(): void }`; `arm` replaces the key's waiting run and does nothing after `dispose` | no |
| `createDelayedRuns` | new | `<K>(timers: PoolTimers) => DelayedRuns<K>` | no |
| `ShapingSessionsDeps` | modified | `+ readonly clock: Clock; + readonly timers: PoolTimers` | yes (argument of `createShapingSessions`, `@livespec/session-pool/server`) |
| `ShapingSessions` | modified | `+ dispose(): void` | yes (`@livespec/session-pool/server`) |
| `AppAdapters.shapingSessionTimers` | new | `shapingSessionTimers?: PoolTimers`; absent → `systemTimers` | no |
| `bindShapingSessions` | modified | `(registry: Registry, a: Pick<AppAdapters, "shapingSessionTimers">) => Registry` | no |

`planReplacement` and its types are imported by relative path and not exported from the package root.

---

## Task 1: Delay and budget of Shaping session replacements — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/session-pool/src/domain/replacement-budget.ts`
- Create: `packages/session-pool/src/server/delayed-runs.ts`
- Modify: `packages/session-pool/src/server/shaping-sessions.ts`
- Modify: `apps/web/src/lib/server/composition/wire-shaping-sessions.ts`
- Modify: `apps/web/src/lib/server/composition/wire.ts` (`AppAdapters`; the `bindShapingSessions` call)
- Create: `packages/session-pool/tests/domain/replacement-budget.test.ts`
- Create: `packages/session-pool/tests/server/delayed-runs.test.ts`
- Create: `packages/session-pool/tests/server/shaping-replacements.test.ts`
- Create: `packages/session-pool/tests/server/shaping-support.ts`
- Modify: `packages/session-pool/tests/server/shaping-sessions.test.ts`
- Modify: `tests/web/composition/shaping-sessions.test.ts`
- Modify: `tests/web/composition/wire.test.ts` ("Failed parent keeps the result for its replacement")

**Interfaces:** see Contracts. Existing: `PoolTimers` (`packages/session-pool/src/server/deps.ts`), `systemTimers` (`@livespec/session-pool/server`), `manualTimers()` (`@livespec/session-pool/testing`), `ManualClock` (`@livespec/contracts/fakes`), `ClockToken`.

- [ ] **Step 1: Write the failing rule tests** in `replacement-budget.test.ts`. `now` is fixed; `s(generation, createdAgoMs, endedAgoMs | null)` builds a `PastSession`.

| Test | Past | Expected |
|---|---|---|
| no session opens | `[]` | `{ kind: "open" }` |
| first replacement waits 10 seconds | generation 1 ended 0 ago | `{ kind: "wait", ms: 10_000 }` |
| time already passed shortens the wait | generation 1 ended 4 s ago | `wait`, 6_000 |
| an elapsed delay opens | generation 1 ended exactly 10 s ago | `open` |
| one, two and four replacements in the window | newest ended 0 ago | `wait` 30_000, 90_000, 90_000 |
| five in the window are spent | generations 2 to 6 in the window | `{ kind: "spent", count: 5, windowMs: 1_800_000 }` |
| six in the window report their count | generations 2 to 7 | `spent`, 6, 1_800_000 |
| a replacement exactly 30 minutes old does not count | five, the oldest created 1_800_000 ms ago | `wait`, 90_000 |
| a replacement one ms younger counts | the oldest created 1_799_999 ms ago | `spent`, 5, 1_800_000 |
| twenty in a day are spent | 20 replacements, one per hour, newest created 1 h ago, ended 0 ago | `spent`, 20, 86_400_000 |
| nineteen in a day are not | 19 replacements, one per hour, newest created 1 h ago, ended 0 ago | `wait`, 10_000 |
| a replacement exactly 24 hours old does not count | 20, the oldest created 86_400_000 ms ago, the others as above | `wait`, 10_000 |
| both limits reached report the shorter window | 20, five of them in the last 30 minutes | `spent`, 5, 1_800_000 |
| generation 1 does not count | generation 1 and four replacements in the window | `wait`, 90_000 |
| a missing end counts from the creation | generation 1 created 3 s ago, end `null` | `wait`, 7_000 |
| a clock set back keeps the delay | generation 1 ended 60 s after `now` | `wait`, 10_000 |

Run: `bun test packages/session-pool/tests/domain/replacement-budget.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 2: Implement `planReplacement`** per design D2 and D3. Run the same command (PASS), then commit: `feat(session-pool): delay and budget rule for session replacements`.

- [ ] **Step 3: Write the failing `delayed-runs.test.ts`**, then implement `createDelayedRuns` in `delayed-runs.ts`:
  - `a run fires once after its delay`: armed at 10 ms; `tick(9)` → 0 runs, `tick(1)` → 1, `tick(100)` → 1
  - `arming again replaces the waiting run`: two `arm("a", …)` → `timers.pending()` is 1 and only the second runs
  - `keys do not affect each other`: cancelling `a` leaves `b` to run
  - `a run may arm its key again`: a run that arms `a` inside itself → pending 1, and the second one runs
  - `dispose cancels all and arms nothing later`: pending 0 after `dispose`, and still 0 after another `arm`

  Run: `bun test packages/session-pool/tests/server/delayed-runs.test.ts` → FAIL (module not found), then PASS. Commit: `feat(session-pool): keyed delayed runs over the pool timers`.

- [ ] **Step 4: Prepare the service tests.** Move `BED`, `setup`, `rows`, `inputsOf`, `keysOf`, `sourceTextsOf`, `contextKeysOf`, `contextRead`, `exit`, `failLaunch`, `failOne`, `addSource` and `sourceAt` from `shaping-sessions.test.ts` to `shaping-support.ts`, taking the bed as an argument. `setup` passes `clock: bed.clock` and its own `timers: manualTimers()`, returned as `timers`, so a tick never runs the pool's timers. Add:
  - `pass(bed, timers, ms)`: `bed.clock.advance(ms)`, then `timers.tick(ms)`
  - `workAndExit(bed, id)`: waits for `running`, finishes the turn, waits for `warmUntil`, then `exit`

  In `shaping-sessions.test.ts`, call `bed.clock.advance(90_000)` before every ensure that is expected to replace a failed session (also inside `failOne`). Change no assertion. Run it before touching the service: PASS.

- [ ] **Step 5: Write the failing `shaping-replacements.test.ts`**, on `SHAPING`. "Opened" is asserted through `rows()` generations, "waiting" through `timers.pending()`. After a tick that should open a session, wait with `until`; a test that nothing opens asserts `timers.pending()` is 0 first.
  - `first replacement waits 10 seconds`: after `workAndExit` and `ensure`: 1 row, pending 1; `pass(9_999)` → 1 row; `pass(1)` → generation 2
  - `delays grow with the replacements in the window`: waits of 10_000, 30_000, 90_000 and 90_000, each with 1 ms less opening nothing
  - `an elapsed delay adds no wait`: `clock.advance(600_000)` before `ensure` → generation 2, pending 0
  - `ensuring again while a replacement waits opens one session`: generation 1 reads its context first; at 4 s and 8 s `addSource` and ensure → pending 1; at 10 s one generation 2; wait with `until` for its context Input, then `contextKeysOf` equals `[shapingContextKey(SHAPING, <its id>, 2)]`, a new context that covers both sources
  - `a timer that fires early waits for the rest`: `timers.tick(10_000)` with the clock advanced by 9_999 → wait with `until` for pending 1 again, then 1 row; `pass(1)` → one generation 2
  - `a failing scheduled ensure is logged`: `pool.replace` throws `new Error("boom")` → one error log `shaping session replacement failed` with exactly `{ shapingId: SHAPING, error: "Error" }`
  - `sessions that finish a turn and exit are stopped`: run to the exit of generation 6 and ensure → 6 rows, pending 0, one error log `shaping session replacement budget spent` with `{ shapingId: SHAPING, count: 5, windowMs: 1_800_000 }`
  - `sessions that work longer are stopped by the daily limit`: before each `workAndExit`, `clock.advance(600_000)`; `pass(90_000)` opens each next one; at the exit of generation 21 ensure → 21 rows, pending 0, one budget error with `{ shapingId: SHAPING, count: 20, windowMs: 86_400_000 }`
  - `the daily limit passes`: then `clock.advance(86_400_000)` and ensure → generation 22
  - `the window alone opens nothing`: then `pass(1_800_000)` → 6 rows
  - `an ensure after the window opens again`: then `addSource` and ensure → generation 7 with `contextKeysOf` equal to `[shapingContextKey(SHAPING, <its id>, 1)]`
  - `an ensure within the window is refused`: budget spent, add a source, ensure → 6 rows, two budget errors
  - `the count survives a restart`: budget spent, a second `setup()` on the same bed ensures → 6 rows
  - `an ensure that cannot read the sessions keeps the waiting replacement`: one waits, `repo.listBySubject` throws once → the ensure rejects, pending 1, and generation 2 opens at 10 s
  - `the failure cap answers first`: three failed launches, then ensure without advancing the clock → only `shaping session failure cap reached` among the errors, pending 0
  - `a retry passes a spent budget once`: `ensure(SHAPING, { retry: true })` → generation 7 without a tick; `workAndExit`, ensure → 7 rows, pending 0, the last budget error has count 6
  - `a retry replaces a waiting replacement`: retry while one waits → generation 2 at once, pending 0; `pass(10_000)` → 2 rows
  - `closing cancels the waiting replacement`: `close` → pending 0; `pass(10_000)` → 1 row
  - `another Shaping's replacement is not affected`: two Shapings wait, one is closed → pending 1, and the other opens at 10 s
  - `disposing cancels every waiting replacement`: two Shapings wait, `dispose()` → pending 0
  - `a running ensure schedules nothing after disposing`: after `ensure` and `workAndExit`, hold `repo.listBySubject` with a gate and ensure; once the gate is reached, `dispose()`, then release → pending 0 and 1 row after the ensure resolves

  For two Shapings, `setup`'s source answers the request with the Shaping id it was asked for, and `rows` takes an optional id that defaults to `SHAPING`.

  Run: `bun test packages/session-pool/tests/server/shaping-replacements.test.ts`. Expected: FAIL; the first test finds 2 rows because the replacement opens at once.

- [ ] **Step 6: Implement in `shaping-sessions.ts`** per design D4 to D8.
  - `doEnsure` calls `delayed.cancel(id)` right after it has read the rows; `doClose` starts with it.
  - After the failure cap and before `source.read`, `openNext` without `retry` calls `planReplacement(rows, clock.now())`: `spent` logs the error and returns; `wait` arms `ensure(id)` and returns.
  - A rejected scheduled ensure is caught and logged as in Step 5.
  - `dispose` is `delayed.dispose`.
  - `ShapingSessionsDeps` now requires `clock` and `timers`, so in the same commit `wire-shaping-sessions.ts` passes `clock: r.resolve(ClockToken)` and `timers: systemTimers`. In `wire.test.ts`, "Failed parent keeps the result for its replacement" fails its parent and ensures at once: pass `{ endedAt: new Date("2026-12-20T09:59:50Z") }` to its `setState`, 10 seconds before the fixed clock of `wireSessions`.
  - In `shaping-sessions.test.ts` of `tests/web`, `a failed Shaping session is replaced` now fails because the clock stands still; Step 7 changes it before the next commit.

  Run: `bun test packages/session-pool tests/web/composition/wire.test.ts` → PASS. Commit: `feat(session-pool): delay and bound Shaping session replacements`.

- [ ] **Step 7: Write the failing composition tests** in `tests/web/composition/shaping-sessions.test.ts`. `setup` takes optional `clock` and `timers`, passed through `extra` as `clock` and `shapingSessionTimers`. Each test emits `exited` and waits for `timers.pending()` to be 1.
  - `a failed Shaping session is replaced` (changed): one `shaping` session while waiting; after advancing clock and timers by 10_000, a second one whose stored `generation` is 2 (`sqliteSessionRepository(app.resolve(StoreToken)).find`)
  - `declining cancels a waiting replacement`: decline → `until` pending is 0; pass 10_000 → one session, and no error log
  - `approving cancels a waiting replacement`: submit a brief, approve → the same expectations
  - `disposed container opens no waiting replacement`: dispose → pending 0; pass 10_000 → no second `create` call on the scripted port

  Run: `bun test tests/web/composition/shaping-sessions.test.ts`. Expected: FAIL; `timers.pending()` never becomes 1, because the wiring still arms `systemTimers`.

- [ ] **Step 8: Implement the wiring.** Add the adapter to `AppAdapters`, pass `a` to `bindShapingSessions`, use `timers: a.shapingSessionTimers ?? systemTimers`, and call `sessions.dispose()` in the binding's disposer after the subscriptions are released. Extend the JSDoc of `bindShapingSessions`: a failed or exited session is replaced after a delay, within a budget. Run the same command → PASS.

- [ ] **Step 9: Full gate.** Run: `task check`. Expected: exit 0. Commit: `feat(web): wire the Shaping session replacement delay (#219)`.

---

## Scenario → test

`R` = `packages/session-pool/tests/server/shaping-replacements.test.ts`, `S` = `packages/session-pool/tests/server/shaping-sessions.test.ts`, `W` = `tests/web/composition/shaping-sessions.test.ts`.

- First replacement waits 10 seconds → R › first replacement waits 10 seconds
- Delays grow with the replacements in the window → R › delays grow with the replacements in the window
- An elapsed delay adds no wait → R › an elapsed delay adds no wait
- Ensuring again while a replacement waits → R › ensuring again while a replacement waits opens one session
- A failing scheduled ensure is logged → R › a failing scheduled ensure is logged
- Sessions that finish a turn and exit are stopped → R › sessions that finish a turn and exit are stopped
- Sessions that work longer are stopped by the daily limit → R › sessions that work longer are stopped by the daily limit
- The daily limit passes → R › the daily limit passes
- The window alone opens nothing → R › the window alone opens nothing
- An ensure after the window opens again → R › an ensure after the window opens again
- An ensure within the window is refused → R › an ensure within the window is refused
- The count survives a restart → R › the count survives a restart
- The failure cap answers first → R › the failure cap answers first
- A retry passes a spent budget once → R › a retry passes a spent budget once
- A retry replaces a waiting replacement → R › a retry replaces a waiting replacement
- Closing cancels the waiting replacement → R › closing cancels the waiting replacement
- Disposing cancels every waiting replacement → R › disposing cancels every waiting replacement
- A running ensure schedules nothing after disposing → R › a running ensure schedules nothing after disposing
- Ensuring twice opens one session → S › ensuring twice opens one session
- A failed session is replaced → S › a failed session is replaced
- A failing handler is logged → W › a failing handler is logged
- Disposed container ignores Shaping events → W › disposed container ignores Shaping events
- Activating a Shaping opens its session → W › activating a Shaping opens its session
- Queued Shaping gets its session on activation → W › queued Shaping gets its session on activation
- Approving or declining closes the session → W › approving or declining closes the session
- A failed Shaping session is replaced → W › a failed Shaping session is replaced
- Added source reaches the running session → W › added source reaches the running session
- Source added to a queued Shaping waits → W › source added to a queued Shaping waits
- Declining cancels a waiting replacement → W › declining cancels a waiting replacement
- Disposed container opens no waiting replacement → W › disposed container opens no waiting replacement
