## 1. Fake ACP agent ends held turns on a named event (#255)

Blocked by: none

- [ ] 1.1 Change the fake ACP agent scenario schema so `hold` accepts `true` or `{ steer: string }` and refuses any other value at start, before answering `initialize` (session-pool: Old hold form is refused)
- [ ] 1.2 End a `{ steer }` held turn right after answering the first steering request whose prompt text contains the named text, on the next microtask; remove the 10 ms timer; keep control `finish` and cancel ending it (session-pool: Held turn ends on the named steer only; domain-contracts: Held turn waits for its control)
- [ ] 1.3 Move `packages/session-pool/src/acp/turns.test.ts` to `hold: { steer: "b" }`, and move `tests/web/session-pool-acceptance.test.ts` "Input reaches a running session at its next step" to `hold: { steer: "ci failed on main" }`

## 2. Chat follows a new message from its position on arrival (#252)

Blocked by: none

- [ ] 2.1 Make the follow decision a pure function in `apps/web/src/lib/features/chat/domain/scroll.ts` over the position measured before the new message renders, with unit tests for "away from bottom does not follow" and "at bottom follows a tall message"
- [ ] 2.2 In `use-chat-scroll.svelte.ts`, measure the list in `$effect.pre` keyed on the newest id and decide from that measurement instead of the cached `#bottom` (ui-chat: Message arrives right after the user scrolls up; View at the bottom follows)
- [ ] 2.3 Add the e2e checks for both new ui-chat scenarios in `tests/e2e/chat-live.e2e.ts`, and record why they are e2e rather than journeys (the race needs the scroll event to be pending, which `agent.act` cannot arrange)

## 3. Time-ordered system ids (#203 root cause)

Blocked by: none

- [x] 3.1 Add the `domain-contracts` contract scenario "System ids follow creation order" (1000 ids of mixed kinds in one burst are strictly increasing by code point) and see it fail
- [x] 3.2 Switch `systemIdGenerator` to `Bun.randomUUIDv7()`
- [x] 3.3 Add the same-instant scenarios: `project-settings` listing under one clock instant with the system `IdGenerator`, and `shaping` queued activation under one clock instant

## 4. Fixture seeds and clone holds without timers (#205, #198)

Blocked by: 3

- [ ] 4.1 Remove `CREATION_GAP_MS` and its sleep from `dev-fixture/server/seed-projects.ts`; prove projects seeded back to back list in seed order (test-determinism: Seeded rows keep their order)
- [ ] 4.2 Replace the board seed `tick` wall-clock spin with a fixture-owned clock offset that `tick` moves by 2 ms and `resetFixture` resets; prove the `ordering` scenario still orders rows as Board row order states
- [ ] 4.3 Remove the `hold-at:<n>:<ms>` clone behaviour from `git-fixture.ts` and the seed schema, so it is refused (test-determinism: Timed hold is refused; A paused clone resumes on release only); update the fixture tests that used it
- [ ] 4.4 Change the journey "Clone progress and Cancel / Progress is shown" to `pause-at:40`, check `40%`, call `releaseClone` from the body, then expect `Project ready`; re-record its cache (`bun run test:journeys --workers 1`) and commit `.e2e/cache/` (user-journeys: Clone progress is held by the fixture)
- [ ] 4.5 Remove the 10 s `COMPOSE_HEAVY_TIMEOUT_MS` override from `tests/web/dev-fixture/fixture-modes.test.ts`, keep the phase timer, and measure the file under CPU load; if any run exceeds 2.5 s, stop and report the slow phase instead of raising a timeout

## 5. Shortcut scope marker as the readiness signal (#132/#144)

Blocked by: none

- [ ] 5.1 Mark the active dialog scope on `<html data-shortcuts-scope>` when `setTopScope` activates it, and remove the attribute when none is active (ui-shell-dialogs: Active scope is marked; Scope mark is removed)
- [ ] 5.2 In `tests/e2e/live.e2e.ts` "top dialog scope only", wait for the top dialog's scope marker and press `r` once; remove the `toPass` retry (test-determinism: Shortcut test presses once)
- [ ] 5.3 Document the readiness convention (`whenHydrated`, the scope marker) in `tests/e2e/support/`

## 6. Named quiet windows for negative checks

Blocked by: none

- [ ] 6.1 Add `quietFor(page, ms, reason)` to `tests/e2e/support/`
- [ ] 6.2 Replace every bare `waitForTimeout` under `tests/e2e/` and `tests/journeys/` with `quietFor`, keeping each window's value and stating what it proves

## 7. Test determinism guards

Blocked by: 1, 4, 6

- [ ] 7.1 Add `tests/repo/test-determinism.test.ts` with rule R1: timers, intervals and sleeps in fake, seed, fixture and test support code fail outside a reasoned allow-list, and a stale allow-list entry fails (test-determinism: New meaning-carrying timer is refused)
- [ ] 7.2 Add rule R2 (a test that stops a `Bun.serve` server and then calls its address) and rule R3 (a test or test support file that sets an executable mode on a file and then executes it), each with a fixture-driven test of the scan (Freed port is refused; Write then exec is refused)
- [ ] 7.3 Add rule R4 with `tests/repo/timeout-baseline.json` generated from today's overrides over 5000 ms; new overrides need a `// timeout:` reason comment; stale baseline entries fail (Unexplained timeout raise is refused; Stale baseline entry is refused; Fixture modes run at the default timeout)
- [ ] 7.4 Add rule R5: a bare `waitForTimeout` under `tests/e2e/` or `tests/journeys/` fails, except inside `quietFor` (Bare wait is refused; The helper may wait)
- [ ] 7.5 Fix every remaining offender at its cause, or list it in the allow-list with a reason; run `bun run check`

## 8. Flaky test process

Blocked by: 7

- [ ] 8.1 Add the flaky test rule to the Conventions of `AGENTS.md`: name the class (time, readiness, shared resource) and the guard in `tests/repo/test-determinism.test.ts` that stops it, or add one
- [ ] 8.2 Add `.github/ISSUE_TEMPLATE/flaky-test.md` asking for the symptom, the failing run, the class, the root cause evidence and the guard; extend the repository test for `AGENTS.md` to check both (repo-scaffold: Flaky test rule and template)
