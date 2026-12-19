## Context

`brainstorm.md` classifies the known flaky tests into three classes: time as a hidden input (A), unobservable readiness (B), and shared OS resources (C). It also records two root causes in the product. This design settles how each fix and each guard is built. Findings from the code that shape the decisions:

- **Ids.** One adapter mints every real id: `systemIdGenerator` in `packages/contracts/src/system/id-generator.ts`, `crypto.randomUUID()`. The app (`composition/compose.ts`) and the dev fixture (`dev-fixture/server/handles.ts`) both use it. `parseId` accepts any non-blank string of up to 200 characters without control characters, so the id format can change freely. Bun 1.4.5 provides `Bun.randomUUIDv7()`. Its docs state that the UUIDs a process returns always increase, also within the same millisecond, through a 12-bit counter with timestamp carry.
- **Ordered reads.** `project-repository`, `change-repository` and the `shaping` and `session-pool` repositories order by `created_at` (or the open time), then `id`. `connection-repository` breaks ties by `ref`, which is the connection's primary key, so it is already total.
- **Chat follow (#252).** `ChatScrollState` (`apps/web/src/lib/features/chat/hooks/use-chat-scroll.svelte.ts`) keeps `#bottom` from the last handled `scroll` event. A new newest id runs the `followsNew` effect with that cached `#bottom`. Under CPU load, the scroll event of the user leaving the bottom can still be queued when the live refresh renders the new message. The effect then follows with `bottom = true` and sets `seen`, so the control never shows. Reproduced 2 of 50 times under load with the project's `workers: 1`; every failure had this symptom.
- **Fake held turn (#255).** `fake-acp-agent.ts:298` ends a `hold: "steer"` turn 10 ms after any steering request. Two tests use it: `packages/session-pool/src/acp/turns.test.ts` (2 tests, one steer each) and `tests/web/session-pool-acceptance.test.ts` (two steers in one turn, the flaky one). The fake already polls a control file, where a `finish` line ends a held turn.
- **Timers that carry meaning, outside test files:**

| Site | What the timer decides | Class |
|---|---|---|
| `session-pool/src/testing/fake-acp-agent.ts:298` | when a held turn ends | A/B |
| `dev-fixture/server/seed-projects.ts:44` `CREATION_GAP_MS` | list order of seeded projects (#205) | A |
| `dev-fixture/server/board-seed-ports.ts` `settle` (via `tick`) | distinct update times, so board rows order by "most recent update" | A |
| `dev-fixture/server/git-fixture.ts` `hold-at:<n>:<ms>` | when a paused clone resumes | A |
| `contracts/src/testing/agent-session.ts` `until`, `session-pool/src/testing/support.ts`, `tests/web/support/sessions.ts` `until` | polling interval of a condition wait (bounded) | not meaning-carrying |
| `contracts/src/testing/forge.ts` `POLL_MS` | polling a real forge's eventual search index | not meaning-carrying |
| `e2e/chrome-headless.ts` | process start poll and stop grace | not meaning-carrying |

- **Settle windows in e2e.** `tests/e2e/*.e2e.ts` uses `page.waitForTimeout` in 10 places, all for negative checks ("no further request over a window"). A fixed window is the only way to observe that nothing happens, so these are a different case from a wait that guesses readiness.
- **Timeout overrides.** About 106 tests override their timeout. The values cluster at 30 s, 10 s and 20 s, mostly for composed-app tests. Most carry no recorded reason.
- **#198 evidence.** `fixture-modes.test.ts` under three times CPU oversubscription, 15 runs: no failure, maximum 2.2 s. The slow phases were `seed flow-order` and `seed the other scenarios`, each 0.3 to 1.1 s, while `compose` took at most 0.3 s. The board seed calls `tick()`, a 3 ms clock spin, between steps. The cost is the seeding through the real services, not composition.
- **Readiness signals.** `<html data-hydrated>` (`use-hydration-marker.svelte.ts`) exists and is used by `whenHydrated`. #144 added a `toPass` retry of a key press, because the shortcut binds in an effect after hydration.

## Goals / Non-Goals

**Goals:**
- Product order ties removed at the source (ids), and product races fixed where a test exposed them (chat follow).
- Every fake, seed and fixture behaviour that a test relies on is driven by an explicit event, not a timer.
- One repository guard per class, in `tests/repo/`, shaped like `loopback-servers.test.ts`: a scan with a short allow-list that names its reasons.
- The symptom fixes of #205, #209 and #144 are replaced.

**Non-Goals:**
- Converting the e2e negative-check settle windows to something else (see D7).
- Reducing the existing per-test timeouts in bulk; only new or changed overrides are guarded (see D6).
- The Rust crate's tests. #191 already fixed them with `test_scripts.rs`; the guard here covers TypeScript only, and Rust keeps its own module rule.

## Decisions

### D1. System ids are UUIDv7 from `Bun.randomUUIDv7()`
`systemIdGenerator.next(kind)` returns `idOf(kind, Bun.randomUUIDv7())`. Ids from one running app then sort, by code point, in the order they were minted. That makes "time then id" a total order matching creation, because the daemon is single-instance (`app-daemon`) and every id comes from that process. No schema change is needed. `SequentialIdGenerator` stays as it is: `<kind>-<n>` is not lexically ordered past 9, but fakes are only used with `ManualClock`-controlled tests that assert exact ids, not order ties. The `domain-contracts` contract test gains a scenario: 1000 ids minted in a burst are strictly increasing.
- *Alternatives:* a monotonic `Clock` (falsifies times); a sequence column (schema change in several tables). Both are rejected in the brainstorm.
- *Not a dependency:* `Bun.randomUUIDv7` is part of the pinned Bun runtime.

### D2. Seeds stop sleeping for order; the board seed keeps a clock-driven step
- `seed-projects.ts`: remove `CREATION_GAP_MS` and the sleep. With D1, projects seeded in the same millisecond list in seed order.
- `board-seed-ports.ts` `tick`: the board orders rows by "most recent update first, then by name" (`ui-board`, Board row order). Update times are not ids, so D1 does not cover them. The seed needs distinct update times to express the `ordering` scenario. `tick` stays, but becomes an explicit move of the clock instead of a wait for wall time. The dev fixture composes with `systemClock`, so the fixture gets a seed clock: `systemClock` plus an offset that only `tick` advances (by 2 ms). This keeps the times real-looking, and makes the step deterministic and instant. The offset lives in the fixture handles and only moves forward: `resetFixture` does not reset it, because rows it keeps must never appear newer than rows written after the reset.
- `git-fixture.ts` `hold-at:<n>:<ms>`: the self-release after `<ms>` is removed, so `hold-at` becomes the same as `pause-at` and is dropped from the seed schema. The journey `Clone progress and Cancel / Progress is shown` asserts `40%`, then calls `releaseClone` (already in `tests/journeys/support/seed.ts`) before it expects `Project ready`. Its recorded cache is re-recorded in the same PR, as the journeys rule requires.
- *Alternative rejected:* a tie-break on change id for the board. It would change the `ui-board` spec order ("then by name") to fit a test.

### D3. The fake ACP agent ends a held turn only on a named event
- The scenario field `hold` takes `true` (as today: a control `finish` or a cancel ends it) or `{ steer: "<text>" }`. With the second form, the turn ends after the fake answers the steering request whose prompt text contains `<text>`. The bare `"steer"` form is removed, and with it the 10 ms timer.
- The fake ends the turn only after the `injected` answer has been written to its output, never on a timer. A microtask is not enough, because the prompt answer could then be written first and the adapter would start a second prompt. This keeps the order the real adapter sees: steering answered, then the prompt returns.
- `turns.test.ts` names the steered text (`{ steer: "b" }`; the match is a substring of the steered prompt text, and each of those tests steers only `b`). A scenario with the removed `hold: "steer"` form fails the scenario schema at start. The acceptance test uses `{ steer: "ci failed on main" }`, so the phase-entry steer cannot end the turn.
- `domain-contracts` / **Fake control hooks** and the `session-pool` workspace requirement state that held turns end only on an explicit event.

### D4. The chat measures the view when a new message arrives
When the newest id changes, `ChatScrollState` decides from the list's current position, read synchronously from the node, not from the cached `#bottom`. "At the bottom" on arrival means: the message that was newest before (the one the view last followed, `#followed`) still ends inside the viewport, within `BOTTOM_SLACK`. When it does, the view follows the new message; when it does not, `#bottom` becomes `false` and `newMessages` shows. This is the product fix: a user who scrolls up just as a message arrives sees the control instead of being pulled down.
- Why anchor on the previous newest message: it is exactly the content the user had in view at the bottom, so the new message's own height can never count as leaving the bottom, and the check needs no measurement taken before the render. An earlier draft measured in `$effect.pre`; apply showed that on Svelte 5.60.2 the `{#each}` block of `ChatMain.svelte` updates before that pre-effect, so the capture already included the new row (157 px off the bottom for a tall message). The anchor does not depend on effect order.
- The position is read from `scrollTop` at decision time, so a scroll the app has not handled yet still counts.
- When nothing was shown before (an empty chat, so nothing was followed yet), the view follows the first message: there is no content the user could lose, and the view is trivially at the bottom.
- When the anchor row is missing from the list (the list was replaced or re-rendered), the view does not move and the control shows: the app never pulls the user away from what they read on uncertain ground.
- The decision is a pure function over the anchor's bottom edge and the viewport (`domain/scroll.ts`), unit-tested; the hook only reads the two rectangles.
- The e2e test then needs no extra wait. Its `toHaveCount(0)` pre-check stays as a statement of the start state, and a short comment notes that the app measures on arrival.
- *Alternative rejected:* a `data-at-bottom` marker that the test waits for. It fixes the test but leaves the user-facing race.

### D5. Readiness convention: tests wait on a signal the app sets
(The `data-shortcuts-scope` marker is product behaviour and is specified in `ui-shell-dialogs`; the convention is specified in `test-determinism`.)
- A test that interacts after hydration waits on `whenHydrated` (`<html data-hydrated>`).
- A test whose action needs a binding made in a later effect waits on a signal of that binding, not a retry loop. For #144: `setTopScope` runs in the dialog stack's effect, and the dialog's `r` bind runs in the dialog content's effect, possibly later. So `<html data-shortcuts-scope="<scope>">` is set only once the top scope is active **and** has at least one binding. `live.e2e.ts` waits for it before pressing `r`, and the `toPass` retry is removed.
- `tests/e2e/support/` documents the convention next to `whenHydrated`.

### D6. Repository guards (`tests/repo/test-determinism.test.ts`)
One file, one `test` per rule, using the same scan approach as `loopback-servers.test.ts` (glob, read, match, list offenders, `expect(offenders).toEqual([])`). The allow-lists are constants in the file, each entry with a one-line reason.

| Rule | Scope | Match | Allowed |
|---|---|---|---|
| R1 no meaning-carrying timers in fakes, seeds and fixtures | `packages/*/src/testing/**`, `packages/*/src/fakes/**`, `apps/web/src/lib/features/dev-fixture/**`, `tests/*/support/**`, `e2e/**` (non-test files) | `setTimeout(`, `setInterval(`, `Bun.sleep(`, `sleep(` | named wait helpers (`until`, the forge `POLL_MS` poll, `chrome-headless.ts` start/stop, the fake agent's control-file poll), listed with reasons |
| R2 no calls to a just-freed port | all `*.test.ts` | a `.stop(` of a `Bun.serve` result followed by a fetch to its port in the same test | none |
| R3 no write-then-exec in tests | `*.test.ts`, `**/testing/**`, `tests/**/support/**` | `chmod`/`0o7` executable mode set on a path the same file then passes to `spawn`/`Bun.spawn`/`$` | none; use committed fixtures, as in `crates/pi-acp/src/test_scripts.rs` |
| R4 timeout overrides carry a reason | `*.test.ts` | a numeric timeout argument over 5000 ms (`}, N)` or `{ timeout: N }`) without a `// timeout:` comment on the same or previous line | a baseline file listing today's overrides, which can only shrink |

- R4 uses a baseline, `tests/repo/timeout-baseline.json`, because about 106 overrides exist today. The guard fails on any override not in the baseline, and on any baseline entry that no longer exists (stale), like `lint/exceptions.json`. A new override needs a reason comment. This keeps the rule cheap to adopt and stops growth.
- R2 is a heuristic over test source. #112's pattern (`stop` then call) is the only known instance, and #143 removed it. The rule keeps it from returning.
- Guards are tests, not oxlint rules: the repo already enforces repository invariants in `tests/repo/`. The oxlint JS plugin in `scripts/lint` is for `bun:test` rules oxlint lacks, not for cross-file scans.

### D7. E2E settle windows are accepted, named and bounded
A negative check needs a window. `page.waitForTimeout` in `tests/e2e` is allowed only through one helper, `quietFor(page, ms, reason)` in `tests/e2e/support/`, so every window states what it proves. A guard rule R5 forbids a bare `waitForTimeout` in `tests/e2e/**` and `tests/journeys/**`. The values stay as they are.

### D8. #198: the board seed cost
The evidence points to the seed steps, not composition. With D2 the `tick` spin is gone, which removes wall-clock waiting from the seeds. The 10 s override in `fixture-modes.test.ts` is removed, so the default 5 s applies, and the phase timer stays (it is cheap and names the slow phase if it ever recurs). If a measured run under load still exceeds 2.5 s, the plan adds a task to profile the seed steps before any timeout is touched.

### D9. Process rule
- `AGENTS.md` gets one convention line: a flaky test issue names its class (time, readiness, shared resource), and its fix names the guard that stops the class, or adds one in `tests/repo/test-determinism.test.ts`.
- `.github/ISSUE_TEMPLATE/flaky-test.md`: fields for symptom, run link, class, root cause evidence, and the guard. This is the first issue template in the repo.

## Risks / Trade-offs

- [A guard flags legitimate code] → each rule has a named allow-list with reasons. R4 uses a shrinking baseline instead of forcing 106 edits.
- [UUIDv7 ids leak creation time] → the ids are local to a single-user daemon on localhost. Creation times are already shown in the UI. No new exposure.
- [Mixed random and v7 ids in existing dev data] → there is no release. Ties among old rows keep today's behaviour; reset dev data if needed.
- [`$effect.pre` measurement order differs across Svelte updates] → covered by a unit test of the follow decision (a pure function over before/after metrics) and the e2e test under load (acceptance: 0 failures in 50 loaded runs).
- [R2/R3 heuristics miss a variant] → they target the known patterns. A new variant is a new issue that, by D9, extends the guard.
- [Seed clock offset makes seeded times drift from the wall clock by a few ms] → only in the dev fixture, never in the product composition.

## Migration Plan

No data migration (no release). Order of work, each step independently green:
1. D3 (fake held turn) and its tests.
2. D4 (chat follow) and the e2e test.
3. D1 (UUIDv7) and D2 (seeds), with the `domain-contracts` contract scenario.
4. D5 (readiness signal) and D7 (`quietFor`).
5. D6 guards R1 to R5, with every offender fixed or listed with a reason.
6. D8 timeout removal and measurement.
7. D9 process files.
Rollback is a revert of the change; nothing persists outside dev data.

Acceptance under load is checked in verify, not in a spec, because load runs are not part of `bun run check`:
- `bun test tests/web/session-pool-acceptance.test.ts -t "Input reaches a running session" --rerun-each 50` beside a parallel `bun test`: 50 of 50 pass.
- `bun run test:e2e tests/e2e/chat-live.e2e.ts -g "New messages control" --repeat-each 50` with every core busy: 50 of 50 pass (baseline before the fix: 48 of 50).
- `bun run test:e2e` beside `LIVESPEC_E2E_PORT=4500 bun run test:e2e` from a second worktree, 5 times (the #252 acceptance).

## Open Questions

- None blocking. R4's baseline is generated once by the plan's first guard task and committed.
