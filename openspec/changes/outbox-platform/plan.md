# Outbox Platform Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** One app-wide effects dispatcher woken by any commit that enqueued effects, with outbox retention (setting 1/7/30 days) and failed effects visible and retryable on `/settings`.

**Architecture:** `@livespec/store` gains a per-handle commit listener called by `transact`, an outbox prune plus a daily retention task fed by a retention port, and a failed effects listing. `@livespec/projects` app settings gain `outboxRetentionDays`. The web composition moves the dispatcher into `wire-effects.ts`, merges per-module handler contributions, wakes through the commit listener, and binds the failed effects service and the retention; the `App` settings tab shows the retention and a failed effects section.

**Tech Stack:** Bun, TypeScript, Kysely on `bun:sqlite`, `@livespec/di`, SvelteKit 3 remote functions, Valibot, e2e Army journeys.

## Global Constraints

- Bun only; exact versions; no new dependency; no schema migration (`store_effects` unchanged).
- Retention choices are exactly `1`, `7`, `30` days; default `30`; UI labels `1 day`, `7 days`, `30 days`.
- Copy: section heading "Failed effects", empty text "No failed effects.", button `Retry`, form label "Outbox retention".
- A pruned payload is the JSON text `null`; failed effects listing never returns payloads.
- Failures of effects, dispatcher runs and the commit listener log at `error`; retention run failures at `warn`.
- `domain/` stays pure; time only through the injected `Clock`/`Scheduler`; tests use `ManualClock` and fake schedulers (no wall-clock waits, see `tests/repo/test-determinism.test.ts`).
- `#lib` imports in `apps/web`; remote functions only in `features/settings/remote/`; mutations through `form`.
- Every commit leaves `bun run typecheck && bun test` green across the repo, not only the touched package.
- e2e and journey steps need `CHROME_HEADLESS_SHELL_PATH` (both) and `E2E_MODEL_BASE_URL`, `E2E_MODEL_ID`, `E2E_MODEL_API_KEY` (journey recording); without them the step is blocked and must be reported, not skipped.

## Review Focus

1. Duplicate idempotency key after prune: re-enqueueing a pruned key must add nothing and run nothing → test in Task 2 ("Pruned key still blocks a second run").
2. A listener throwing after commit must not turn a committed command into a reported failure → Task 1 "Throwing listener does not fail the unit".
3. Retry from the UI while the handler still fails: the effect goes back to `pending`, fails again later; the list must not show stale `failed` rows that are now pending → Task 4 test "retry of a still-failing effect returns it to pending and leaves the list" (asserts `list()` excludes it right after `retry`, handler called once).
4. A retention source answering a non-integer (e.g. `7.5`) or `NaN` must prune nothing → Task 2 adds `7.5` and `NaN` cases to "Invalid retention prunes nothing".
5. A failed effect row with a `null` last error (reset by a previous success) must still render → Task 5 component renders an empty error cell; `listFailedEffects` maps `null` to `""`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `CommitListener` | new | `{ onCommit(effects: readonly EnqueuedEffect[]): void; onError(error: unknown): void }` | yes (`@livespec/store`) |
| `attachCommitListener` | new | `<DB>(db: Kysely<DB>, listener: CommitListener) => () => void` | yes |
| `transact` | modified | same signature; after commit calls `commitListenersOf(db)` with `enqueuedEffects` when non-empty | yes |
| `pruneDoneEffects` | new | `(db: Kysely<OutboxTables>, beforeMs: number) => Promise<number>`; condition `state = 'done' and updated_at < beforeMs and payload <> 'null'` | yes |
| `OutboxRetention` | new | `{ run(): Promise<number>; start(): void; stop(): Promise<void>; settled(): Promise<void> }` | yes |
| `OutboxRetentionDeps` | new | `{ db: Kysely<OutboxTables>; clock: Clock; retentionDays: () => Promise<number>; logger: Logger; scheduler?: Scheduler }` | yes |
| `createOutboxRetention` | new | `(deps: OutboxRetentionDeps) => OutboxRetention`; interval `OUTBOX_RETENTION_INTERVAL_MS = 86_400_000` | yes |
| `FailedEffectRow` | new | `{ readonly id: number; readonly kind: string; readonly idempotencyKey: string; readonly lastError: string; readonly failedAt: Date }` | yes |
| `listFailedEffects` | new | `(db: Kysely<OutboxTables>) => Promise<readonly FailedEffectRow[]>`; order `updated_at desc, id desc` | yes |
| `AppSettings.outboxRetentionDays` | new field | `OutboxRetentionDays = 1 \| 7 \| 30`; `AppSettingsPatch.outboxRetentionDays?: OutboxRetentionDays`; stored-key and issue path `settings.outboxRetentionDays`, message `must be 1, 7 or 30` | yes (`@livespec/projects`) |
| `EffectHandlerContribution` | new | `{ readonly module: string; readonly handlers: (r: Resolver) => Readonly<Record<string, EffectHandler>> }` | no (web composition) |
| `mergeEffectHandlers` | new | `(r: Resolver, contributions: readonly EffectHandlerContribution[]) => Readonly<Record<string, EffectHandler>>`; throws `DuplicateEffectKindError` | no |
| `DuplicateEffectKindError` | new | `Error` with message `effect kind "<kind>" is contributed by both "<a>" and "<b>"` | no |
| `FailedEffects` | new | `{ list(): Promise<readonly FailedEffectRow[]>; retry(id: number): Promise<boolean> }` | no |
| `FailedEffectsToken`, `OutboxRetentionToken` | new | DI tokens in `tokens.ts` | no |
| `WireAdapters.effectHandlers` | new | `effectHandlers?: readonly EffectHandlerContribution[]` (appended after module contributions) | no |
| `UiAdapters.effectHandlers` | new | same type, forwarded by `composeApp` | no |
| `OutboxRetentionDays`, `OUTBOX_RETENTION_CHOICES`, `DEFAULT_OUTBOX_RETENTION_DAYS` | new | `type OutboxRetentionDays = 1 \| 7 \| 30`; `const OUTBOX_RETENTION_CHOICES = [1, 7, 30] as const`; `DEFAULT_OUTBOX_RETENTION_DAYS: OutboxRetentionDays = 30`; defined in `domain/retention.ts`, exported from the root and from the client-safe entry `@livespec/projects/retention` (apply iteration 3) | yes (`@livespec/projects`) |
| `appSettingsFormSchema` | modified | adds `outboxRetentionDays: v.pipe(v.picklist(["1", "7", "30"]), v.transform(Number))` (a `select` posts strings) | no |
| `toFailedEffectView` | new | `(row: FailedEffectRow) => FailedEffectView` (`failedAt.toISOString()`) in `features/settings/server/failed-effects.ts` | no |
| `SettingsDecorators.failedEffects` | new | `failedEffects?: (s: FailedEffects) => FailedEffects` | no |
| `getFailedEffects` | new | `query(() => Promise<readonly FailedEffectView[]>)`, `FailedEffectView = { id: number; kind: string; idempotencyKey: string; lastError: string; failedAt: string /* ISO */ }` | no |
| `retryFailedEffect` | new | `form(v.object({ id: v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1)) }), …)` with the id in a hidden input (`as("hidden", String(id))`), used as `.for(String(id))` (apply iteration 3: `form.for` takes a string key); `.set`s `getFailedEffects` with `toFailedEffectView` rows | no |
| `seedFailedEffect` | new | fixture `command(v.object({ key: v.string(), lastError: v.string() }), …)`; journey helper `seedFailedEffect(browser, { key, lastError })` | no |

---

## Task 1: Store commit listeners — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/store/src/commit-listeners.ts`, `packages/store/src/commit-listeners.test.ts`
- Modify: `packages/store/src/transaction.ts`, `packages/store/src/outbox/enqueue.ts` (doc comment), `packages/store/src/index.ts`, `packages/store/src/public-api.test.ts`

**Interfaces:** Produces `CommitListener`, `attachCommitListener`.

- [ ] **Step 1:** Write failing tests in `commit-listeners.test.ts` with `createTestStore`: "listener receives only new effects after commit" (enqueue key `a`, then `a` again plus `b` in a second unit; second call receives `[b]` only; assert `onCommit` ran after commit: inside `onCommit` start `const seen = db.selectFrom("store_effects").selectAll().execute()` without awaiting, and after `await transact` assert `await seen` holds the row), "no new effect, no call" (events only; throwing unit), "throwing listener does not fail the unit" (A throws `new Error("boom")`, `onError` of A gets it, B called, `transact` resolves the value), "throwing error callback does not fail the unit" (A's `onCommit` and `onError` both throw; B called; `transact` resolves), "listeners run in attach order", "detached listener is not called", "listeners are per handle" (second `createTestStore`).
- [ ] **Step 2:** Run `bun test packages/store/src/commit-listeners.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `attachCommitListener` with a `WeakMap<object, CommitListener[]>` like `projectors.ts`; detach removes that entry by identity. Export an internal `commitListenersOf(db)` snapshot.
- [ ] **Step 4:** In `transact`, after `db.transaction().execute(...)` resolves, if `result.enqueuedEffects.length > 0` call each listener in a `try/catch` routing to its `onError`, itself guarded by a second `try/catch` that swallows; return the result.
- [ ] **Step 5:** Add `attachCommitListener` to `index.ts` and to the sorted list in `public-api.test.ts`; add the doc line on `enqueueEffect`: "Calling this outside `transact` notifies no commit listener."
- [ ] **Step 6:** Run `bun test packages/store` → PASS; `bun run typecheck` → no errors.
- [ ] **Step 7:** Commit `feat(store): commit listeners notified of newly enqueued effects`.

---

## Task 2: Store outbox retention and failed effects listing — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1 (both edit `packages/store/src/index.ts` and `public-api.test.ts`; no shared symbols)

**Files:**
- Create: `packages/store/src/outbox/retention.ts`, `packages/store/src/outbox/retention.test.ts`, `packages/store/src/outbox/failed-effects.ts`, `packages/store/src/outbox/failed-effects.test.ts`
- Modify: `packages/store/src/index.ts`, `packages/store/src/public-api.test.ts`, `packages/store/src/outbox/test-support.ts` (add `insertEffectRow(db, { kind, key, state, updatedAt, payload?, lastError? })` and `createRecordingLogger()` returning a `Logger` plus `lines: { level, msg, fields }[]`; reuse the existing `createFakeClock`, `createManualScheduler`, `createDeferred`)

**Interfaces:** Produces `pruneDoneEffects`, `createOutboxRetention`, `OutboxRetention`, `OutboxRetentionDeps`, `OUTBOX_RETENTION_INTERVAL_MS`, `listFailedEffects`, `FailedEffectRow`. Uses `Logger` from `@livespec/contracts`; tests use `createRecordingLogger` from `outbox/test-support.ts`.

- [ ] **Step 1:** Failing tests in `retention.test.ts`:
  - "old done effects lose their payload and keep their key": rows `done` at now−8d, now−7d exactly, now−6d, `failed` and `pending` at now−8d; `pruneDoneEffects(db, now−7d)` returns `1`; only the first has `payload === "null"` and `last_error === null`.
  - "pruned key still blocks a second run": after pruning, `transact` + `uow.enqueueEffect({ kind, idempotencyKey: same })` → `{ added: false }`; `createEffectDispatcher(...).runDue()` with a recording handler → `0` attempts.
  - "retention repeats daily and reads the retention each run": `createManualScheduler`, `createFakeClock`; source returns 30 then 1; `start()`, `await settled()`, advance 24 h and fire → two runs, second pruned a row 2 days old.
  - "failed run does not stop the retention": source throws first, then 7; first run logs `warn`, second prunes.
  - "invalid retention prunes nothing": sources `0`, `-1`, `7.5`, `NaN` each → `warn` logged, row 8 days old keeps payload.
  - "stop waits for the run and ends the task": a source gated on a deferred promise; `stop()` resolves only after release; firing the scheduler afterwards runs nothing.
- [ ] **Step 2:** Failing tests in `failed-effects.test.ts`: "failed effects are listed newest first" (`a` failed at 10:00, `b` at 11:00, `c` done, plus `d` failed at 11:00 with higher id than `b` → order `d, b, a`; no `payload` key on rows; `failedAt` equals `new Date(updated_at)`), "retried effect leaves the listing" (`dispatcher.retryFailed(id)` → not listed), and "null last error lists as empty string".
- [ ] **Step 3:** Run `bun test packages/store/src/outbox/retention.test.ts packages/store/src/outbox/failed-effects.test.ts` → FAIL.
- [ ] **Step 4:** Implement `pruneDoneEffects` (single `updateTable`, return `Number(numUpdatedRows)`), and `createOutboxRetention` following `packages/usage/src/server/retention-sweep.ts` (start/tick/guarded/stop/settled shape); `run()` reads `retentionDays()`, throws `RangeError` when `!Number.isInteger(days) || days < 1`, prunes with `clock.now() − days·86_400_000`; `guarded` logs `info` with the count and `warn` on error.
- [ ] **Step 5:** Implement `listFailedEffects` (`orderBy("updated_at","desc").orderBy("id","desc")`, select no payload, `lastError: row.last_error ?? ""`).
- [ ] **Step 6:** Export from `index.ts`; update `public-api.test.ts` (`OUTBOX_RETENTION_INTERVAL_MS`, `createOutboxRetention`, `listFailedEffects`, `pruneDoneEffects`).
- [ ] **Step 7:** Run `bun test packages/store` → PASS.
- [ ] **Step 8:** Commit `feat(store): outbox retention prune and failed effects listing`.

---

## Task 3: Outbox retention app setting — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/projects/src/domain/values.ts`, `app-settings.ts`, `validate-settings.ts`, `app-settings.test.ts`, `validate-settings.test.ts`, `packages/projects/src/server/app-settings-service.test.ts`, `packages/projects/src/store/repositories.test.ts` (stored-row reads), `packages/projects/src/store/rows.ts` (if the stored read needs the default), `packages/projects/src/testing/repository-contract.ts`, `packages/projects/src/index.ts` (export `OutboxRetentionDays`, `OUTBOX_RETENTION_CHOICES`); full `AppSettings` literals in `tests/web/composition/compose.test.ts` (~609), `tests/web/composition/project-settings.test.ts` (~65), `tests/web/dev-fixture/settings-seed.test.ts` (~307)

**Interfaces:** Produces `AppSettings.outboxRetentionDays`, `OutboxRetentionDays`, `OUTBOX_RETENTION_CHOICES`.

- [ ] **Step 1:** Failing tests (stored-row reads in `packages/projects/src/store/repositories.test.ts` beside the `reviewerIndependence` ones; patch and change cases in `app-settings-service.test.ts`; defaults in `app-settings.test.ts`): defaults include `outboxRetentionDays: 30`; stored row without both `reviewerIndependence` and retention reads `false`/`30`; stored row with `reviewerIndependence: true` and no retention reads `true`/`30`; stored `14` throws starting `corrupt app settings` naming `settings.outboxRetentionDays`; patch `14` refused at `settings.outboxRetentionDays` with message `must be 1, 7 or 30`; patch `7` at version 1 → version 2, history changed `["outboxRetentionDays"]`, one `app.settings-changed` with `changed: ["outboxRetentionDays"]`.
- [ ] **Step 2:** Run `bun test packages/projects` → FAIL.
- [ ] **Step 3:** Add the type, default, merge (`patch.outboxRetentionDays ?? value.outboxRetentionDays`), the patch check and stored read (missing → 30, like `reviewerIndependence`), and allow the key in `validateAppSettings`' known keys.
- [ ] **Step 4:** Update the listed full `AppSettings` literals, then run `bun run typecheck && bun test packages/projects tests/web/composition tests/web/dev-fixture` → PASS.
- [ ] **Step 5:** Commit `feat(projects): outbox retention app setting`.

---

## Task 4: App-wide effects composition — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2, Task 3

**Files:**
- Create: `apps/web/src/lib/server/composition/wire-effects.ts`, `tests/web/composition/effects.test.ts`, `tests/web/composition/support/app-setup.ts` (the `setup`/`approvable` helpers moved out of `wire.test.ts`, which then imports them)
- Modify: `wire-shapings.ts`, `wire-reviews.ts`, `wire-scouts.ts`, `wire-settings.ts` (`SettingsDecorators.failedEffects`), `wire.ts` (adapter type, `bindEffects` as the outermost wrapper, `startEffects`), `tokens.ts`, `compose.ts` (start retention; forward `ui.effectHandlers`), `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts` ("container from AppConfig" at ~253 resolves `FailedEffectsToken` and `OutboxRetentionToken`), `docs/design/workbench/30-platform.md`

**Interfaces:** Consumes Task 1–3 contracts. Produces `EffectHandlerContribution`, `mergeEffectHandlers`, `DuplicateEffectKindError`, `FailedEffects`, `FailedEffectsToken`, `OutboxRetentionToken`, `WireAdapters.effectHandlers`, `UiAdapters.effectHandlers`.

- [ ] **Step 1:** Failing tests in `tests/web/composition/effects.test.ts` (reuse the `setup` helper pattern of `wire.test.ts`, with a fake scheduler that never fires and `ManualClock`): "any command's effect runs without the timer" (contribution `{ module: "test", handlers: () => ({ "test.ping": h }) }`; `startEffects`; `transact` on the store enqueuing `test.ping`; the handler resolves a deferred, and the test awaits that deferred (proving the listener, not the test, triggered the run), then awaits `dispatcher.wake()` to let the run finish; assert the handler was called once, the effect is `done` and the fake scheduler never fired); "a duplicate effect kind fails composition" (contribution for `forge.comment`-style kind taken from `shapingEffectHandlers` keys; `resolve(EffectDispatcherToken)` throws `DuplicateEffectKindError` naming kind, `shapings` and `test`); "effects are not woken by events" (spy on `dispatcher.wake` after `startEffects`; raw insert outside any unit, publish the three events; assert zero `wake` calls and the handler not called); "failed effect is logged at error" (recording logger, `ManualClock`, fake scheduler; do NOT call `startEffects`, drive with `runDue()` and `clock.advance` past each backoff so the listener's wakes are no-ops on a stopped dispatcher); "retry through the failed effects service runs the effect" (`retry` resolves `true` after the handler ran; state `done`; `list()` empty); "retry of an effect that is not failed" (`false`, `false`, no call); "retry of a still-failing effect returns it to pending and leaves the list" (Review Focus 3); "outbox retention reads the app setting" (set `outboxRetentionDays` 7 via `AppSettingsToken.change`; rows 8 and 6 days old; `await app.resolve(OutboxRetentionToken).run()`); "a Shaping approval reaches the forge without runDue" (start effects, approve a Shaping as in "approved Shaping reaches the forge through the outbox", await the forge fake's comment through a deferred, no `runDue()` call).
- [ ] **Step 2:** Update "effects dispatcher stops on dispose" in `wire.test.ts`: resolve `EffectDispatcherToken` and `OutboxRetentionToken` first (both are lazy singletons); patch `dispatcher.stop` and the retention's `stop` to push `"dispatcher"`/`"retention"`, and `ts.db.destroy` to push `"store"` as today; inside the patched `dispatcher.stop`, before delegating, `await transact` on `ts.db` enqueuing `test.ping` (contribution passed to the wiring, handler records calls); after `dispose()` assert the handler was never called and the order is `["dispatcher", "retention", "store"]` or `["retention", "dispatcher", "store"]` (both bindings live in `bindEffects`; only "before store" and "listener detached before stop" are required). Disposal relative to other modules is fixed by binding position (Step 6), not asserted. Keep "failed forge effects are retried at the next start", "approved Shaping reaches the forge through the outbox", the reviews follow-up and scouts app tests unchanged.
- [ ] **Step 3:** Run `bun test tests/web/composition/effects.test.ts tests/web/composition/wire.test.ts` → new tests FAIL.
- [ ] **Step 4:** Implement `wire-effects.ts` with `bindEffects(registry: Registry, a: AppAdapters): Registry` (type-only import of `AppAdapters` from `./wire.ts`, as `wire-settings.ts` does; `FailedEffectsToken` value wrapped with `decorated(a.decorateSettingsServices?.failedEffects, …)` from `wire-settings.ts`): `mergeEffectHandlers` (iterate contributions, track `kind → module`, throw on repeat), `bindEffects(registry, a)` binding `EffectDispatcherToken` (handlers from `[shapingsEffectContribution, reviewsEffectContribution, scoutsEffectContribution, ...(a.effectHandlers ?? [])]`, `onFailed`/`onError` log `error`, then `attachCommitListener(store, { onCommit: () => void dispatcher.wake(), onError: (e) => logger.error("effects wake failed", …) })`; dispose: detach, then `stop()`), `FailedEffectsToken` (`list: () => listFailedEffects(store)`, `retry: async (id) => { const ok = await dispatcher.retryFailed(id); if (ok) await dispatcher.wake(); return ok; }`), `OutboxRetentionToken` (`createOutboxRetention({ … retentionDays: async () => (await r.resolve(AppSettingsToken).get()).value.outboxRetentionDays })`, dispose `stop()`).
- [ ] **Step 5:** In `wire-shapings.ts` remove the dispatcher binding and event subscriptions; export `shapingsEffectContribution = { module: "shapings", handlers: (r) => shapingEffectHandlers(shapingForgeOf(r.resolve(ProjectForgeToken))) }`. Turn `reviewsEffectHandlers`/`scoutsHandlers` into `reviewsEffectContribution` (`module: "reviews"`) and `scoutsEffectContribution` (`module: "scouts"`), keeping lazy dep resolution. Move `scheduler` from `ShapingAdapters` to the effects binding (`a.scheduler`).
- [ ] **Step 6:** `wire.ts`: add `effectHandlers?` to the adapters type, make `bindEffects` the outermost call of the chain (`bindEffects(bindChat(…), a)`) so disposal (reverse binding order) stops the listener, retention and dispatcher before every module whose handlers they run, rewrite `startEffects` to `for (const { id } of await scope.resolve(FailedEffectsToken).list()) await dispatcher.retryFailed(id); await dispatcher.start();`. `compose.ts`: `scope.resolve(OutboxRetentionToken).start()` right after the usage retention sweep start; forward `ui.effectHandlers`; add `effectHandlers` to `UiAdapters`.
- [ ] **Step 7:** Run `bun test tests/web/composition` → PASS; `bun run typecheck` → no errors.
- [ ] **Step 8:** In `30-platform.md` §7 status table, move the two "Deferred until triggered" rows (#241 dispatcher, #247 retention/failed) to the top block next to "Shaping forge writes, review follow-ups", reworded as "Effects dispatcher (one app-wide, woken per commit with effects) | R4 | follows" and "Outbox retention, failed effects shown and retryable | R10b, R11 | follows".
- [ ] **Step 9:** Run `bun run check` up to tests (`bun run typecheck && bun run lint && bun run format:check && bun test`) → PASS.
- [ ] **Step 10:** Commit `feat(web): one app-wide effects dispatcher woken per commit, outbox retention and failed effects service`.

---

## Task 5: Settings UI for retention and failed effects — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Normal
**Blocked by:** Task 4

**Files:**
- Create: `apps/web/src/lib/features/settings/remote/failed-effects.remote.ts`, `apps/web/src/lib/features/settings/components/FailedEffectsSection.svelte`, `apps/web/src/lib/features/settings/hooks/use-failed-effects.svelte.ts`, `apps/web/src/lib/features/settings/schemas/failed-effect.schema.ts`, `apps/web/src/lib/features/dev-fixture/server/fixture-effects.ts`
- Create (also): `apps/web/src/lib/features/settings/server/failed-effects.ts` (`toFailedEffectView`), `tests/web/dev-fixture/fixture-effects.test.ts`
- Modify: `AppSettingsForm.svelte`, `AppTab.svelte`, `schemas/app-settings.schema.ts`, `remote/app-settings.remote.ts`, `settings.types.ts` (`FailedEffectView`), `features/dev-fixture/server/handles.ts` (`effectHandlers` inside the `handles.active` block), `features/dev-fixture/server/settings-counters.ts` (`failedEffects.list` counted), `fixture-reset.ts`, `remote/fixture.remote.ts` (`seedFailedEffect`), `tests/journeys/support/seed.ts`, `tests/repo/journeys-check.ts` (`seedFailedEffect` in `SEED_ALLOWED`), `tests/e2e/support/fixture.ts` (`seedFailedEffect` helper), `tests/journeys/settings-app.journey.ts`, `tests/e2e/settings-request-count.e2e.ts`, `tests/web/settings/schemas.test.ts`, `.e2e/cache/`

**Interfaces:** Consumes `FailedEffectsToken`, `UiAdapters.effectHandlers`, `OUTBOX_RETENTION_CHOICES`. Produces `getFailedEffects`, `retryFailedEffect`, `seedFailedEffect`.

- [ ] **Step 1:** Failing unit tests: `schemas.test.ts` parses `outboxRetentionDays: "7"` to `7` and refuses `"14"`; `tests/web/dev-fixture/fixture-effects.test.ts` "dev fixture effect can be seeded failed" (build the container through `devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1" })` as the other dev-fixture tests do, call `seedFailedEffect`, `list()` holds it, `retry` → `done`, fixture reset removes `kind = 'fixture.effect'` rows).
- [ ] **Step 2:** Run `bun test tests/web/settings tests/web/dev-fixture/fixture-effects.test.ts` → FAIL.
- [ ] **Step 3:** Implement `fixture-effects.ts`: `fixtureEffectContribution` and `seedFailedEffect(db, clock, { key, lastError })` inserting a `failed` row of kind `fixture.effect` (payload `{}`, `consecutive_failures` 3); `resetFixtureEffects(db)` deleting `kind = 'fixture.effect'` rows, called from `clearStoredData` in `fixture-reset.ts` as its own statement after `clearBoardData` (which keeps deleting only `shaping.%`); wire `effectHandlers` into the fixture `ui` adapters; add the `seedFailedEffect` fixture command and journey helper.
- [ ] **Step 4:** Spike first: in a throwaway branch of the form, confirm with the dev server that a `select` field and a hidden field reach the Valibot schema as strings (SvelteKit 3 remote `form` coerces only `as("number")`); if they arrive as numbers, use `v.number()` instead and update Contracts. Then add the retention to the form: schema field (picklist of strings transformed to number, per Contracts), `saveAppSettings` passes `outboxRetentionDays`, `AppSettingsForm.svelte` adds a `SettingsField` "Outbox retention" with `<select {...fields.outboxRetentionDays.as("select", String(stored.value.outboxRetentionDays))}>` over `OUTBOX_RETENTION_CHOICES` (option values `"1"`, `"7"`, `"30"`, labels `1 day` / `7 days` / `30 days`), issues for `outboxRetentionDays` (the form-error re-key already strips `settings.`).
- [ ] **Step 5:** Implement `failed-effects.remote.ts`: `getFailedEffects = query(async () => (await failedEffects().list()).map(toView))` with ISO `failedAt`; `retryFailedEffect = form(failedEffectIdSchema, async ({ id }) => { await failedEffects().retry(id); getFailedEffects().set((await failedEffects().list()).map(toFailedEffectView)); })`; each row's form carries the id via `as("hidden", String(id))`. `use-failed-effects.svelte.ts` exposes the query and `form.for(id)`. `FailedEffectsSection.svelte`: `<section aria-labelledby="failed-effects-title">`, `<h2>Failed effects</h2>`, a list (`<ul>`) of rows showing kind, key, last error, `<time datetime>` and a `Retry` submit button per row, or `<p>No failed effects.</p>`; added to `AppTab.svelte` after `<AppSettingsForm />`. Load `svelte-coding-standards` and `svelte-core-bestpractices` before writing.
- [ ] **Step 6:** Run `bun test tests/web/settings tests/web/dev-fixture` and `bun run typecheck` → PASS.
- [ ] **Step 7:** Count `failedEffects.list` in `settings-counters.ts` through the `SettingsDecorators.failedEffects` decorator (as for skills/mcp), so `settingsCalls` includes it; add the `seedFailedEffect` helper to `tests/e2e/support/fixture.ts`; add "Failed effects reads do not grow with rows" to `tests/e2e/settings-request-count.e2e.ts` like the library pairs (1 vs 20 rows, equal `{ requests, serviceCalls }`). Run `bun run test:e2e -- settings-request-count` → PASS.
- [ ] **Step 8:** Add journeys to `tests/journeys/settings-app.journey.ts`: `App settings form / Change the outbox retention` (choose `7 days`, save, reload, `toHaveValue`), `Failed effects section / Failed effect is shown` (seed `fixture:1` / `forge unavailable`; expect texts and `Retry` button), `Failed effects section / Retry runs the effect` (seed, `agent.act("Click the Retry button of the failed effect fixture:1")`, expect "No failed effects.", reload, still), `Failed effects section / No failed effects`. First run `bun run test:journeys:replay` to find existing App-tab journeys made stale by the new select and section; record the new and stale ones with `bun run test:journeys --workers 1`, then `bun run test:journeys:replay` → PASS; commit the `.e2e/cache/` entries.
- [ ] **Step 9:** Run `bun run check` → PASS.
- [ ] **Step 10:** Commit `feat(web): outbox retention setting and failed effects section on the App tab`.

---

## Scenario → test

**sqlite-store**
- Listener receives the new effects after commit → `packages/store/src/commit-listeners.test.ts` "listener receives only new effects after commit"
- No new effect, no call → same file "no new effect, no call"
- Throwing listener does not fail the unit → same file
- Listeners run in attach order → same file
- Detached listener is not called → same file
- Listeners are per handle → same file
- Old done effects lose their payload and keep their key → `packages/store/src/outbox/retention.test.ts`
- Pruned key still blocks a second run → `retention.test.ts`
- Retention repeats daily and reads the retention each run → `retention.test.ts`
- Failed run does not stop the retention → `retention.test.ts`
- Invalid retention prunes nothing → `retention.test.ts`
- Stop waits for the run and ends the task → `retention.test.ts`
- Failed effects are listed newest first → `packages/store/src/outbox/failed-effects.test.ts`
- Retried effect leaves the listing → `failed-effects.test.ts`

**composition-root** (baseline scenarios keep their existing tests in `tests/web/composition/wire.test.ts` / `compose.test.ts`)
- Container from AppConfig (modified: failed effects service, outbox retention resolve) → `tests/web/composition/compose.test.ts` "container from AppConfig" (the test that resolves `EffectDispatcherToken`; add the two tokens)
- Effects dispatcher stops on dispose (modified) → `wire.test.ts` "effects dispatcher stops on dispose"
- Any command's effect runs without the timer → `tests/web/composition/effects.test.ts`
- A duplicate effect kind fails composition → `effects.test.ts`
- Failed effect is logged at error → `effects.test.ts`
- Retry through the failed effects service runs the effect → `effects.test.ts`
- Retry of an effect that is not failed → `effects.test.ts`
- Dev fixture effect can be seeded failed → `tests/web/dev-fixture/fixture-effects.test.ts`
- Effects are not woken by events → `effects.test.ts`
- Outbox retention reads the app setting → `effects.test.ts`
- Approved Shaping reaches the forge through the outbox, Failed forge effects are retried at the next start, Follow-up effect handler is registered, Finding decisions resume at start (unchanged) → existing `wire.test.ts` / `reviews.test.ts` tests

**scout-results**
- Shaping scout loop through the app, Delivered once after a restart, Scout fails and is reported, Missed end is repaired at start (requirement modified, scenarios unchanged) → existing scouts app tests in `tests/web/composition/wire.test.ts` (must pass without the `scouts.changed` wake)

**project-settings**
- Defaults on first start (modified) → `packages/projects/src/domain/app-settings.test.ts`
- Stored settings from before the independence setting (modified) → `packages/projects/src/store/repositories.test.ts`
- Stored settings from before the retention setting → `packages/projects/src/store/repositories.test.ts`
- Stored retention outside the choices fails the read → `packages/projects/src/store/repositories.test.ts`
- Retention outside the choices is refused → `app-settings-service.test.ts`
- Retention change is versioned and announced → `app-settings-service.test.ts`
- Remaining baseline scenarios (unchanged) → existing tests in `packages/projects`

**ui-settings-library**
- Change the outbox retention → `tests/journeys/settings-app.journey.ts` "App settings form / Change the outbox retention"
- Change the session limit, Shaping limit above the total is refused, Stale app settings save is refused, Change from another tab shows live (unchanged) → existing journeys / `tests/e2e/settings.e2e.ts`
- Failed effect is shown → `settings-app.journey.ts` "Failed effects section / Failed effect is shown"
- Retry runs the effect → `settings-app.journey.ts` "Failed effects section / Retry runs the effect"
- No failed effects → `settings-app.journey.ts` "Failed effects section / No failed effects"
- Failed effects reads do not grow with rows → `tests/e2e/settings-request-count.e2e.ts`
- Library page requests do not grow with rows, Project settings requests do not grow with rows, An edit refreshes in the same request, The DSN never reaches the browser (unchanged) → existing `tests/e2e/settings-request-count.e2e.ts` / `settings.e2e.ts`
