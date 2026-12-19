# Deterministic Ordering and Tests Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md` (read both; decisions D1–D9 are referenced below).

**Goal:** Remove the root causes of the known flaky tests (#252, #255, #203/#205, #198/#209, #132/#144) and add repository guards that stop each flaky class from returning.

**Architecture:** Product fixes where a flaky test exposed a product defect (time-ordered system ids; the chat decides whether to follow a new message from the position measured before it renders). Test-side fixes replace timers with explicit events (the fake ACP agent's named steer, the fixture clock offset, release-only clone holds) and readiness markers. One repository test file scans for the known patterns of each class.

**Tech Stack:** Bun 1.4.5 (`Bun.randomUUIDv7`, `bun:test`, `Bun.Glob`), TypeScript, valibot, Svelte 5 runes (`$effect.pre`), SvelteKit, Playwright, e2e Army journeys.

## Global Constraints

- Bun only (`bun`, `bunx`); no new dependency; exact versions unchanged.
- TDD: each behaviour starts with a failing test.
- No retries (`retries`, `--rerun`, `toPass` around one's own action) and no timeout raises as a fix.
- English for code, comments and commits; follow `coding-standards`, `svelte-coding-standards` for Svelte code; `#lib` imports in `apps/web`.
- Production lint suppressions need a `lint/exceptions.json` entry approved by the owner; do not add any without asking.
- A journey change commits its re-recorded `.e2e/cache/` in the same PR.
- `bun run check` passes at the end of every task.

## Review Focus

1. A new chat message while the view sits exactly at `BOTTOM_SLACK` (24 px) from the bottom: it must follow, not show the control. Task 2 pins it with a unit test at 24 and 25 px.
2. A steering request that does not contain the named text, sent while the named one is still to come: the turn must stay running. Task 1 pins it in the named-steer test (no `turn-ended` after the first steer).
3. `resetFixture` after a board seed: the next seed's update times continue from the current offset (never reset backwards), so a second `ordering` seed in the same dev server still orders rows correctly. Task 4 pins it.
4. A test file with a timeout override inside a template string or comment: the R4 scan must not count it. Task 7 pins it with a fixture case.
5. A dialog stack that goes from two dialogs to one: `data-shortcuts-scope` names the remaining top scope once it has bindings, not absent. Task 5 pins it.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `systemIdGenerator` (`@livespec/contracts/system`) | modified | `IdGenerator`; `next(kind) => idOf(kind, Bun.randomUUIDv7())` | no (internal package API, same type) |
| `FakeAcpTurn.hold` (`@livespec/session-pool/testing`) | modified | `hold?: true \| { steer: string }` (valibot: `v.optional(v.union([v.literal(true), v.object({ steer: v.pipe(v.string(), v.minLength(1)) })]))`); the `"steer"` literal is removed | no (test entry) |
| `followsArrival` (`apps/web/src/lib/features/chat/domain/scroll.ts`) | new | `(anchor: { readonly bottom: number } \| undefined, viewport: { readonly bottom: number }, newestId: string \| undefined, followedId: string \| undefined) => boolean`; true when `newestId !== undefined && newestId !== followedId` and either `followedId === undefined` (empty chat: nothing shown before, so follow) or `anchor !== undefined && anchor.bottom - viewport.bottom <= BOTTOM_SLACK`; a missing anchor row with a known `followedId` does not follow. Deviation (apply, Task 2 STOP): was `(before: ScrollMetrics, …)` measured in `$effect.pre`; Svelte 5.60.2 renders the `{#each}` before that pre-effect, so the anchor on the previous newest row replaces it (design D4) | no |
| `<html data-shortcuts-scope>` | new | attribute on `document.documentElement`; value = the top dialog scope string (`formatDialogRef(top)`) once that scope has at least one binding; absent when no dialog scope is active or it has no binding yet | no (DOM contract for tests, specified in `ui-shell-dialogs`) |
| `activeScopeMark` (`apps/web/src/lib/shared/utils/shortcuts.ts`) | new | `ShortcutTable.activeScopeMark(topScope: string \| null): string \| undefined`; returns `topScope` when it is non-null and has a binding, else `undefined` | no |
| `FixtureClock` (`apps/web/src/lib/features/dev-fixture/server/fixture-clock.ts`) | new | `createFixtureClock(base: () => number = Date.now)`; returns `{ now(): Date; advance(ms: number): void }` implementing `Clock`; `now()` = `new Date(base() + offsetMs)`. Internal deviation: the optional `base` parameter lets unit tests fake the wall clock (no tolerances); the default keeps production wiring unchanged. `reset()` dropped as dead code (unused in production). | no
| `DevAdapters.adapters()` return (`apps/web/src/dev/dev-extensions.ts`) | modified | adds optional `clock?: Clock`; `composeApp` deps add `clock?: Clock` (absent → `systemClock`) | no |
| clone behaviour schema (`dev-fixture/schemas/seed.ts`) | modified | `hold-at:<n>:<ms>` branch removed; `pause-at:<n>`, `succeed`, `fail:<code>` unchanged | no |
| `quietFor` (`tests/e2e/support/quiet.ts`) | new | `(page: Page, ms: number, reason: string) => Promise<void>` | no |
| `tests/repo/timeout-baseline.json` | new | `{ "entries": [{ "file": string, "line": string, "ms": number, "count": number }] }`; `line` is the trimmed source line, `count` its occurrences in the file (multiset), sorted by file then line | no |
| R1 allow-list (`tests/repo/test-determinism.test.ts`) | new | `readonly { file: string; line: string; count: number; reason: string }[]`, keyed on file plus trimmed line, `count` for identical lines in one file | no |
| `.github/ISSUE_TEMPLATE/flaky-test.md` | new | markdown issue form with front matter `name: Flaky test`, `labels: [flaky]`; sections Symptom, Failing run, Class (time / readiness / shared resource), Root cause evidence, Guard | no |

---

## Task 1: Fake ACP agent ends held turns on a named event — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/testing/fake-acp-agent.ts`
- Modify: `packages/session-pool/src/acp/turns.test.ts`
- Modify: `packages/contracts/src/testing/agent-session.ts` (contract test "a held turn waits for its control", using the existing `AgentSessionSubject.finishTurn(id)` hook)
- Modify: `packages/session-pool/src/acp/fixtures.test.ts` (new scenario tests)
- Modify: `tests/web/session-pool-acceptance.test.ts`

**Interfaces:** Produces `FakeAcpTurn.hold` (Contracts).

- [ ] **Step 1: Failing test, old form refused.** In `fixtures.test.ts`, `test("Old hold form is refused")`: spawn the fake directly (`Bun.spawn` with the command `fakeAcpAgentCommand` gives, stdin piped) on a scenario with `turns: [{ hold: "steer" }]` (cast through `unknown`); expect a non-zero exit code, stderr naming `hold`, and an empty record file (no `initialize` answered). `rig` would reject before returning an `r`, so do not use it here.
- [ ] **Step 2: Failing test, named steer only.** In `turns.test.ts`, `test("Held turn ends on the named steer only")`: scenario `{ capabilities: { steering: true }, turns: [{ hold: { steer: "ci failed on main" } }] }`; deliver `i1` "start", then `i2` "phase entry", wait until one `_session/steering` is recorded, then expect no `turn-ended` update; deliver `i3` "ci failed on main"; `until` one `turn-ended`; expect `promptTexts(r)` length 1 and `promptTexts(r, "_session/steering")` equal `[["phase entry"], ["ci failed on main"]]`.
- [ ] **Step 3: Failing test, steering answer precedes the prompt answer.** Same file, `test("Named steer is answered before the turn ends")`: with `hold: { steer: "b" }`, deliver `a` then `b`; expect `deliver(b)` to return `steered` (not `started`), exactly one `turn-started` and one `turn-ended`, and `promptTexts(r)` length 1. This pins the order the 10 ms timer used to give (design D3).
- [ ] **Step 4: Run** `bun test packages/session-pool/src/acp/turns.test.ts packages/session-pool/src/acp/fixtures.test.ts` → the three new tests FAIL.
- [ ] **Step 5: Implement.** Change `turnSchema.hold` as in Contracts. In the fake, a named steer must not end the turn until its steering response is on the wire. A microtask is not enough: `finish` resolves `done`, and `runPrompt` can return in the same drain, before the steering response is written, so the adapter sees an idle session and starts a second prompt. Route `_session/steering` through a handler that records the request, writes the answer, and only then ends the turn: keep `steeringAnswer` pure (it returns `{ answer, endsTurn }`), and in the `_session/steering` handler return the answer and set `state.pendingEnd = true`; end the turn from the fake's output stream `write` in `runFakeAcpAgent`: the handler stores the named steering request's JSON-RPC id in `state.pendingEnd` (an id, not a boolean); when a written chunk holds the response with that id, clear it and call `state.inflight?.finish({})` in the `process.stdout.write(chunk, cb)` callback. Framing is verified: the SDK's `ndJsonStream` (`core/stream.js` `writeJson`) writes each message as one `JSON.stringify(message) + "\n"` chunk through a serialised writer; still scan every line of the chunk. Extract the check as a pure `answersRequest(chunk: string, id: string | number): boolean` with its own unit test. The callback fires once the bytes reach stdout, which is enough to order the steering answer before the prompt answer. Read the steered text from `params.prompt` text blocks (same shape `promptTexts` parses). Remove the `setTimeout`. Scenario parse failure already exits before `initialize` through `v.parse`; keep it.
- [ ] **Step 6: Update users.** `turns.test.ts` "Steering agent takes the Input at its next step" and "Prompt continues the daemon trace": `hold: { steer: "b" }`. `session-pool-acceptance.test.ts` "Input reaches a running session at its next step": `hold: { steer: "ci failed on main" }`.
- [ ] **Step 7: Contract scenario.** In `describeAgentSessionContract`, add `test("a held turn waits for its control")`: start a turn, await several event-loop turns (`await Bun.sleep(0)` three times is allowed in a contract test file; it is not support code), expect state `running`; release through `finishTurn(id)` and expect `idle`. It runs against `ScriptedAgentSession` and the ACP adapter.
- [ ] **Step 8: Run** `bun test packages/session-pool packages/contracts tests/web/session-pool-acceptance.test.ts` → PASS; then `--rerun-each 50` on the acceptance test beside a parallel `bun test` → 50/50.
- [ ] **Step 9: Commit** `test(session-pool): end held fake turns on a named steer, not a timer (#255)`.

---

## Task 2: Chat follows a new message from its position on arrival — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Modify: `apps/web/src/lib/features/chat/domain/scroll.ts`
- Modify: `tests/web/chat/chat-view.test.ts` ("scroll decisions" block)
- Modify: `apps/web/src/lib/features/chat/hooks/use-chat-scroll.svelte.ts`
- Modify: `tests/e2e/chat-live.e2e.ts`

**Interfaces:** Produces `followsArrival` (Contracts). Read `svelte-coding-standards` and `svelte-core-bestpractices` before editing the hook.

- [ ] **Step 1: Failing unit tests** in the "scroll decisions" block of `tests/web/chat/chat-view.test.ts` (one place for scroll decisions):
  - Anchor ends at the viewport bottom (`{ bottom: 600 }`, viewport `{ bottom: 600 }`), `"m2"`, `"m1"` → `true` (at bottom; the new row below does not matter).
  - Anchor ends 1500 px below the viewport → `false` (scrolled up).
  - Slack edge: anchor 24 px below → `true`; 25 px below → `false`; anchor above the viewport bottom (negative distance) → `true`.
  - Anchor `undefined` → `false` (unknown position never pulls the user).
  - Same newest as followed → `false`; `newestId` undefined → `false`.
- [ ] **Step 2: Run** `bun test tests/web/chat/chat-view.test.ts` → FAIL (`followsArrival` not exported).
- [ ] **Step 3: Implement** `followsArrival` in `scroll.ts` with `BOTTOM_SLACK`; remove `followsNew` and its cases (its only other caller is the hook changed in Step 5).
- [ ] **Step 4: Run** the unit test → PASS.
- [ ] **Step 5: Hook change.** In `ChatScrollState`, replace the `followsNew` effect with one `$effect` keyed on the newest id: when `this.#restored` and the node exists, read the anchor row (`[data-message-id="<#followed>"]` via the existing `#find`) and the node's `getBoundingClientRect()` synchronously, and call `followsArrival(anchorRect, nodeRect, id, this.#followed)`. On true: set `#followed = id` and `queueMicrotask(() => this.toBottom())`. On false (and `id !== this.#followed`): set `#bottom = false` (so `newMessages` shows) and leave `#followed` unchanged until the user returns to the bottom (`toBottom` or a scroll that reaches the bottom sets it to the newest, as `#measure` does today for `#seen`). No `$effect.pre`, no timer. Use `untrack` as today for non-key reads.
- [ ] **Step 6: E2E checks** in `chat-live.e2e.ts`:
  - `test("Message arrives right after the user scrolls up")`: seed 25 long messages, open at the bottom, then in one `page.evaluate` install a window-level capturing `scroll` listener that calls `stopImmediatePropagation()` (so the app's listener never runs, the worst case of a pending event; checked on chrome-headless-shell 159: a window capture listener stops the element's own listener), set `scrollTop = 0`, and post through the fixture remote; remove the listener after the assertions. Expect the `New messages` control visible and the new message not in viewport. Run it on the old code first: it MUST fail there (the app follows from its stale `#bottom = true`); this is the test-first proof of the race.
  - `test("View at the bottom follows")`: seed, open at bottom, post a 6-line message, expect it in viewport and the control count 0.
  - Add a one-line comment that these are e2e, not journeys, because the pending scroll event cannot be arranged through `agent.act`.
- [ ] **Step 7: Run** `bun run test:e2e tests/e2e/chat-live.e2e.ts` → PASS; then under load (every core busy with `yes > /dev/null`) `--repeat-each 50 -g "New messages control"` → 50/50.
- [ ] **Step 8: Commit** `fix(ui-chat): decide following a new message from the position on arrival (#252)`.

---

## Task 3: Time-ordered system ids — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/system/system.test.ts`
- Modify: `packages/contracts/src/system/id-generator.ts`
- Modify: `packages/projects/src/server/project-service.test.ts`
- Modify: `packages/shapings/src/server/commands.test.ts` (and `test-support.ts` to accept `ids`)

**Interfaces:** Produces `systemIdGenerator` (Contracts).

- [ ] **Step 1: Failing contract test.** Add `test("system ids follow creation order")` in `system.test.ts`: 1000 ids alternating `change`, `project`, `session`; each compares greater (`>` on strings) than the one before. Run → FAIL with random UUIDs.
- [ ] **Step 2: Implement** `next: (kind) => idOf(kind, Bun.randomUUIDv7())`; update the adapter's doc comment ("time-ordered UUIDv7").
- [ ] **Step 3: Run** `bun test packages/contracts` → PASS.
- [ ] **Step 4: Same-instant listing test.** Write it before Step 2 if executing strictly test-first (it fails on random ids about half the time per pair, so loop 20 fresh setups to make the failure certain). In `project-service.test.ts`, `test("Projects created in the same instant")`: `setupServices({ ids: systemIdGenerator })` (the `ManualClock` does not move), add `acme/api` then `acme/web`, list → `acme/api` first, over 20 fresh setups.
- [ ] **Step 5: Same-instant queued activation.** Let `setupShapings` take `ids?: IdGenerator` (default `SequentialIdGenerator`). In `commands.test.ts`, `test("Queued Shapings opened in the same instant activate in open order")`: limit 1, open three Shapings without moving the clock using `systemIdGenerator`, decline the active one, expect the second opened is active.
- [ ] **Step 6: Run** `bun test packages/projects packages/shapings packages/contracts` → PASS.
- [ ] **Step 7: Commit** `feat(contracts): time-ordered system ids so creation order breaks time ties (#203)`.

---

## Task 4: Fixture seeds and clone holds without timers — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Hard
**Blocked by:** Task 3 (tasks.md: 4 blocked by 3)

**Files:**
- Modify: `apps/web/src/lib/features/dev-fixture/server/seed-projects.ts`
- Create: `apps/web/src/lib/features/dev-fixture/server/fixture-clock.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/server/handles.ts` (`Handles.clock`, `FixtureAdapters.clock`), `board-seed-ports.ts` (`Pick<Handles, "gates" | "signals" | "clock">`), `fixture-reset.ts`
- Modify: `apps/web/src/dev/dev-extensions.ts`, `apps/web/src/dev/adapters.server.ts` (pass `clock`), `apps/web/src/hooks.server.ts` (forward `clock`), `apps/web/src/lib/server/composition/compose.ts` (`deps.clock`)
- Modify: `apps/web/src/lib/features/dev-fixture/server/git-fixture.ts`, `apps/web/src/lib/features/dev-fixture/schemas/seed.ts`
- Modify: `tests/web/dev-fixture/git-fixture.test.ts`, `tests/web/dev-fixture/fixture-modes.test.ts` (`composeWith` passes `clock: adapters.clock`; the "every override is present" key list gains `"clock"`), `tests/web/dev-fixture/fixture-provider.test.ts` (its `composeApp` call passes `clock`), `tests/web/dev-fixture/fixture-clock.test.ts` (create)
- Modify: `tests/journeys/connections-projects.journey.ts`, `.e2e/cache/**` (re-recorded)

**Interfaces:** Consumes `systemIdGenerator` (Task 3). Produces `FixtureClock`, `DevAdapters.adapters().clock`.

- [ ] **Step 1: Seeded project order without sleep.** First remove `CREATION_GAP_MS` and the `Bun.sleep` on a scratch run of `fixture-modes.test.ts` with Task 3 reverted, to see the order test fail at least once in 20 runs; then, with Task 3 in place, add the test (seed `acme/api` and `acme/web` back to back through the composed fixture, list → seed order) and run it 20 times → PASS.
- [ ] **Step 2: `FixtureClock` unit tests** (`fixture-clock.test.ts`): `advance(2)` moves `now()` by 2 ms relative to wall time; returned dates are independent. Implement `FixtureClock` per Contracts.
- [ ] **Step 3: Wire the clock.** `composeApp` takes `deps.clock?: Clock` used where `systemClock` is passed to `wireApp` (not the file logger); absent → `systemClock`, so the product composition is unchanged. Dev adapters return `clock: handles.clock` only with `LIVESPEC_DEV_FIXTURE=1`; `hooks.server.ts` destructures and forwards it like the other overrides; update `composeWith` in `fixture-modes.test.ts` and the `composeApp` call in `fixture-provider.test.ts` to pass it, and add `"clock"` to the override key list. `board-seed-ports.ts` `tick` becomes `handles.clock.advance(2)` with no wait. The offset is never reset backwards: `resetFixture` leaves it, because rows it keeps (projects, settings) must not appear newer than rows written after the reset; `reset()` exists for unit tests only.
- [ ] **Step 4: Board order test.** In `fixture-modes.test.ts` "seedBoard drives the real services", assert the `ordering` scenario rows (`beta` waiting first, then `gamma`, `alpha`) order as Board row order states, then `resetFixture`, seed `ordering` again and assert the same order (Review Focus 3). Run it before Step 3's `tick` change with `tick` stubbed to a no-op to see it fail.
- [ ] **Step 5: Remove `hold-at`.** Failing test in `fixture-modes.test.ts`: `safeParse(seedCloneSchema, { behaviour: "hold-at:40:2000" }).success` is `false` (replaces the current `true` assertion). Remove the branch from `seed.ts`, and from `git-fixture.ts` the `hold-at:${number}:${number}` union member, its parse branch, the `startsWith("hold-at:")` check, the `holdMs` split and timer in `pauseAt`, and its doc comment; drop the `hold-at:40:50` test in `git-fixture.test.ts` and add `test("pause-at:40 stays paused until released")` that awaits several event-loop turns, expects the clone unresolved, calls the release, and expects it resolved.
- [ ] **Step 6: Journey.** In `connections-projects.journey.ts` "Clone progress and Cancel / Progress is shown": `seedClone(browser, "pause-at:40")`; after checking `receiving` and `40%`, call `releaseClone(browser)`; then expect `Project ready` (default timeout) and the `Open project` link. Re-record with `bun run test:journeys --workers 1 tests/journeys/connections-projects.journey.ts`; then `bun run test:journeys:replay` → PASS. Commit `.e2e/cache/`.
- [ ] **Step 7: Timeout.** Remove `COMPOSE_HEAVY_TIMEOUT_MS` and its uses from `fixture-modes.test.ts`; keep the phase timer. Run the file under load (`--rerun-each 15`, every core busy twice over). If any run exceeds 2500 ms, STOP the task before committing Step 7, keep Steps 1–6 committed, and report the phase log to the parent; the timeout is not restored and the task is not closed until the slow phase is fixed or the parent decides.
- [ ] **Step 8: Run** `bun test tests/web/dev-fixture` and `bun run check` → PASS.
- [ ] **Step 9: Commit** `test(dev-fixture): seed order and clone holds without wall-clock waits (#205, #198)`.

---

## Task 5: Shortcut scope marker as the readiness signal — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `apps/web/src/lib/shared/hooks/use-shortcuts.svelte.ts`
- Modify: `apps/web/src/lib/shared/utils/shortcuts.ts` (`ShortcutTable.activeScopeMark`)
- Modify: `tests/web/shared/shortcuts.test.ts`
- Modify: `tests/e2e/live.e2e.ts`
- Modify: `tests/e2e/support/fixture.ts` (convention comment next to `whenHydrated`, plus `whenShortcutScope(page, scope)`)

**Interfaces:** Produces `<html data-shortcuts-scope>` (Contracts).

- [ ] **Step 1: Failing tests** in `tests/web/shared/shortcuts.test.ts` (pure, no DOM library): a table with no binding in `fixture:a` → `activeScopeMark("fixture:a")` is `undefined`; after `add("fixture:a", "r", …)` → `"fixture:a"`; after the unbind → `undefined`; `activeScopeMark(null)` → `undefined`; with bindings in `fixture:a` and `fixture:b`, `activeScopeMark("fixture:b")` → `"fixture:b"` (Review Focus 5).
- [ ] **Step 2: Implement** `activeScopeMark`. In `ShortcutsHook`, keep `#topScope` as `$state` and add one `$effect` (in the constructor, next to the keydown listener) that writes `document.documentElement.dataset.shortcutsScope` from `this.#table.activeScopeMark(this.#topScope)`, deleting the key for `undefined`; `bind` and its unbind bump a `$state` version counter the effect reads, so the mark follows bindings added in later effects (the #132 race: `setTopScope` runs in the dialog stack's effect, the `r` bind in the dialog content's effect).
- [ ] **Step 3: E2E.** In `live.e2e.ts` "top dialog scope only": after the two dialogs are visible, `await whenShortcutScope(page, <top dialog ref>)`, press `r` once, expect `r pressed: 1`; remove the `toPass` block. Add `whenShortcutScope` = `page.locator(`html[data-shortcuts-scope="${scope}"]`).waitFor({ state: "attached" })`.
- [ ] **Step 4: Run** `bun test tests/web/shared` and `bun run test:e2e tests/e2e/live.e2e.ts` → PASS.
- [ ] **Step 5: Commit** `fix(ui-shell-dialogs): mark the active shortcut scope once it has bindings (#132)`.

---

## Task 6: Named quiet windows for negative checks — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `tests/e2e/support/quiet.ts`
- Modify: `tests/e2e/connections.e2e.ts`, `tests/e2e/settings-request-count.e2e.ts`, `tests/e2e/specs-request-count.e2e.ts`, `tests/e2e/board-live.e2e.ts`, `tests/e2e/live.e2e.ts` (13 sites today), and any other file `rg -l "waitForTimeout" tests/e2e tests/journeys` lists

**Interfaces:** Produces `quietFor` (Contracts).

- [ ] **Step 1: Implement** `quietFor(page, ms, reason)`: `await page.waitForTimeout(ms)`; the doc comment states that a negative check needs a window and `reason` names what it proves (shown in the Playwright step title via `test.step(\`quiet ${ms} ms: ${reason}\`, ...)`).
- [ ] **Step 2: Replace** every bare `waitForTimeout` with `quietFor`, keeping each value and writing a reason from the surrounding assertion (for example `"no getBoard after a single-flight refresh"`). `watchRequests` in `live.e2e.ts` uses `quietFor` too.
- [ ] **Step 3: Run** `bun run test:e2e` → PASS; `rg "waitForTimeout" tests/e2e tests/journeys` lists only `support/quiet.ts`.
- [ ] **Step 4: Commit** `test(e2e): name every negative-check quiet window`.

---

## Task 7: Test determinism guards — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5
**Difficulty:** Hard
**Blocked by:** Task 1, Task 4, Task 6 (tasks.md: 7 blocked by 1, 4, 6). Added: Task 2 and Task 5, because R5 and R1 scan `tests/e2e/**` and `tests/e2e/support/**`, which both tasks edit; running the guard before them would allow-list their offenders instead of fixing them.

**Files:**
- Create: `tests/repo/test-determinism.test.ts`
- Create: `tests/repo/determinism-scan.ts` (pure scan functions, so each rule is unit-tested on inline source strings)
- Create: `tests/repo/timeout-baseline.json`
- Modify: offenders the scan reports (fix at cause, or allow-list with a reason)

**Interfaces:** Consumes `quietFor` (Task 6), the fake agent without timers (Task 1), seeds without timers (Task 4).

- [ ] **Step 1: Scan functions with failing unit tests.** In `determinism-scan.ts`, export one pure function per rule over `(file: string, source: string)` returning offending line numbers: `meaningTimers`, `freedPortCalls`, `writeThenExec`, `timeoutOverrides` (returns `{ line, ms }`; the tokenizer gets fixture cases for a regex literal and a division, so a `/` cannot hide a timeout for timeouts over 5000 ms in the `}, N)`, `{ timeout: N }` and `setDefaultTimeout(N)` forms, where `N` is a numeric literal with optional `_` separators or a module `const` initialised with one in the same file, and ignoring comments and string or template literals through a small tokenizer that tracks `//`, `/* */`, quotes and backticks; Review Focus 4), `bareWaits`. Unit-test each in `test-determinism.test.ts` on inline sources taken from the spec scenarios (a fake ending a turn with `setTimeout`; `server.stop()` then `fetch(server.url)`; `chmod 0o755` then `Bun.spawn`; a 20000 ms timeout without a comment; `page.waitForTimeout(1500)` in a test file; the same inside `quietFor`).
- [ ] **Step 2: Run** → FAIL; implement the functions; run → PASS.
- [ ] **Step 3: Repository rules.** Add one `test` per rule that globs its scope (D6 table), applies the scan, filters the rule's allow-list (a `const` map `file → reason`), and expects `[]`; a second assertion fails on allow-list entries whose file no longer offends (stale).
  - R1 scope: `packages/*/src/testing/**`, `packages/*/src/fakes/**`, `packages/*/test/fixtures/**`, `apps/web/src/lib/features/dev-fixture/**`, `tests/*/support/**`, `e2e/**`, excluding `*.test.ts` and `node_modules`. The allow-list (Contracts) is keyed on file plus trimmed line, so a new timer in an allow-listed file still fails: `packages/contracts/src/testing/agent-session.ts` `until` poll; `packages/contracts/src/testing/forge.ts` both `POLL_MS` polls of a real forge's eventual search index; `packages/session-pool/src/testing/support.ts` and `tests/web/support/sessions.ts` `until` polls; `packages/session-pool/src/testing/fake-acp-agent.ts` control-file `setInterval`; `packages/model-pools/test/fixtures/fake-acp-agent.ts` the two keep-alive `setInterval(() => {}, 1000)` (keep the process open, decide nothing); `tests/web/support/helpers.ts` the recording timer wrapper; `e2e/chrome-headless.ts` the start poll and the stop grace timer.
  - R2 and R3 scope: `**/*.test.ts`, `**/testing/**`, `tests/**/support/**`, excluding `node_modules`.
  - R5 scope: `tests/e2e/**`, `tests/journeys/**`, except `tests/e2e/support/quiet.ts`.
- [ ] **Step 4: R4 baseline.** Generate `timeout-baseline.json` once from `timeoutOverrides` over `**/*.test.ts` (excluding lines with a `// timeout:` comment), with a `count` per identical line, and commit it; the rule fails on an override whose occurrences exceed its entry's count or have no entry, and on entries whose count is higher than the occurrences found (stale). Confirm `tests/web/dev-fixture/fixture-modes.test.ts` has no entry (Task 4 removed its override).
- [ ] **Step 5: Offenders.** Run `bun test tests/repo/test-determinism.test.ts`; fix each reported offender at its cause, or add an allow-list entry with a reason when the timer only paces a bounded wait. Never allow-list a timer that decides an outcome.
- [ ] **Step 6: Run** `bun run check` → PASS.
- [ ] **Step 7: Commit** `test(repo): guard against the known flaky test patterns`.

---

## Task 8: Flaky test process — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Easy
**Blocked by:** Task 7

**Files:**
- Modify: `AGENTS.md`
- Create: `.github/ISSUE_TEMPLATE/flaky-test.md`
- Modify: `tests/repo/agents-md.test.ts`

- [ ] **Step 1: Failing test** in `agents-md.test.ts`, `test("Flaky test rule and template")`: `AGENTS.md` contains `tests/repo/test-determinism.test.ts`, `time`, `readiness` and `shared resource`; `.github/ISSUE_TEMPLATE/flaky-test.md` contains `Symptom`, `Failing run`, `Class`, `Root cause evidence`, `Guard`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Write** one Conventions bullet in `AGENTS.md`: "Flaky tests: an issue names its class (time, readiness or shared resource) and the fix names the guard in `tests/repo/test-determinism.test.ts` that stops the class, or adds one; no retries or timeout raises as a fix." Write the template per Contracts.
- [ ] **Step 4: Run** `bun test tests/repo` and `bun run check` → PASS.
- [ ] **Step 5: Commit** `docs: flaky test rule and issue template`.

---

## Verify-time acceptance (not in `bun run check`)

From `design.md` Migration Plan; run in `/opsx-verify`:
- `bun test tests/web/session-pool-acceptance.test.ts -t "Input reaches a running session" --rerun-each 50` beside a parallel `bun test` → 50/50.
- `bun run test:e2e tests/e2e/chat-live.e2e.ts -g "New messages control" --repeat-each 50` with every core busy → 50/50 (before: 48/50).
- `bun run test:e2e` beside `LIVESPEC_E2E_PORT=4500 bun run test:e2e` from a second worktree, 5 times → all pass.

---

## Scenario → test

- test-determinism / Seeded rows keep their order → `tests/web/dev-fixture/fixture-modes.test.ts` seeded project order (Task 4 Step 1) and board order (Task 4 Step 4)
- test-determinism / A paused clone resumes on release only → `tests/web/dev-fixture/git-fixture.test.ts` "pause-at:40 stays paused until released"
- test-determinism / Timed hold is refused → `fixture-modes.test.ts` `seedCloneSchema` refuses `hold-at:40:2000`
- test-determinism / Shortcut test presses once → `tests/e2e/live.e2e.ts` "top dialog scope only"
- test-determinism / Bare wait is refused → `tests/repo/test-determinism.test.ts` `bareWaits` unit case + R5 rule
- test-determinism / The helper may wait → `test-determinism.test.ts` `bareWaits` case inside `quietFor`
- test-determinism / New meaning-carrying timer is refused → `test-determinism.test.ts` `meaningTimers` case + R1 rule
- test-determinism / Write then exec is refused → `test-determinism.test.ts` `writeThenExec` case + R3 rule
- test-determinism / Freed port is refused → `test-determinism.test.ts` `freedPortCalls` case + R2 rule
- test-determinism / Unexplained timeout raise is refused → `test-determinism.test.ts` `timeoutOverrides` case + R4 rule
- test-determinism / Stale baseline entry is refused → `test-determinism.test.ts` R4 stale-entry assertion
- test-determinism / Fixture modes run at the default timeout → `test-determinism.test.ts` R4 rule (no entry, no override for `fixture-modes.test.ts`)
- domain-contracts / Ids are unique and valid → `packages/contracts/src/testing/id-generator.ts` contract (existing)
- domain-contracts / System ids follow creation order → `packages/contracts/src/system/system.test.ts` "system ids follow creation order"
- domain-contracts / Sequential ids are predictable → existing `SequentialIdGenerator` test in `packages/contracts`
- domain-contracts / Forge checks can be arranged, Decider failures can be arranged, Delivered Inputs are recorded, Clone progress can be scripted, Clone can be held for a cancel → existing fake tests in `packages/contracts` (unchanged)
- domain-contracts / Held turn waits for its control → `packages/contracts/src/testing/agent-session.ts` "a held turn waits for its control" (run against `ScriptedAgentSession` and the ACP adapter)
- session-pool / Adapter passes the port contract → `packages/session-pool/src/acp/contract.test.ts` (existing)
- session-pool / Repositories agree → existing repository contract tests
- session-pool / Held turn ends on the named steer only → `turns.test.ts` "Held turn ends on the named steer only"
- session-pool / Old hold form is refused → `fixtures.test.ts` "Old hold form is refused"
- ui-chat / Older messages load on scroll, New message arrives live → existing `tests/e2e/chat-live.e2e.ts` tests
- ui-chat / New messages control → `tests/e2e/chat-live.e2e.ts` "New messages control" (existing, plus load run at verify)
- ui-chat / Message arrives right after the user scrolls up → `chat-live.e2e.ts` "Message arrives right after the user scrolls up" + `tests/web/chat/chat-view.test.ts` away-from-bottom case
- ui-chat / First message of an empty chat follows → `chat-live.e2e.ts` "First message of an empty chat follows" + `chat-view.test.ts` empty-chat case
- ui-chat / View at the bottom follows → `chat-live.e2e.ts` "View at the bottom follows" + `chat-view.test.ts` at-bottom case
- ui-shell-dialogs / Top dialog scope only → `tests/e2e/live.e2e.ts` "top dialog scope only"
- ui-shell-dialogs / Typing does not trigger shortcuts, Duplicate binding → existing tests (unchanged)
- ui-shell-dialogs / Active scope is marked → `tests/web/shared/shortcuts.test.ts` `activeScopeMark` bound and replace cases + `tests/e2e/live.e2e.ts` "top dialog scope only"
- ui-shell-dialogs / Scope mark is removed → `shortcuts.test.ts` `activeScopeMark(null)` and unbind cases
- project-settings / Projects are listed in creation order, Empty list → existing `packages/projects` tests
- project-settings / Projects created in the same instant → `packages/projects/src/server/project-service.test.ts` "Projects created in the same instant"
- shaping / The third Shaping is queued … Raising the limit activates queued Shapings (7 existing) → existing `packages/shapings/src/server/commands.test.ts`
- shaping / Queued Shapings opened in the same instant activate in open order → `commands.test.ts` same-instant test
- user-journeys / Seed does not operate the UI, Usage/Settings/Waiting/Chat seeded through the fixture → existing journeys and `tests/journeys/support/seed.ts` refusal test
- user-journeys / Clone progress is held by the fixture → `tests/journeys/connections-projects.journey.ts` "Clone progress and Cancel / Progress is shown"
- repo-scaffold / Generated and local files stay untracked, Example env file is not ignored, AGENTS.md names the commands, AGENTS.md names layout and conventions → existing `tests/repo` tests
- repo-scaffold / Flaky test rule and template → `tests/repo/agents-md.test.ts` "Flaky test rule and template"
