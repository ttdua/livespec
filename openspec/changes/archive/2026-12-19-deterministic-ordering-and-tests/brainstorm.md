## Design Summary

### Intent

Ten flaky-test issues have been filed in two weeks (#112, #132, #163, #187, #198, #203, #225, #252, #255; #135 is related). Each was fixed one test at a time, and new ones keep appearing. This change removes the **causes** of the known flakiness and adds guards so the same kinds of flakiness cannot come back unnoticed. It also revisits earlier fixes that only moved the symptom.

The project has no release yet (only the separate `pi-acp-v0.1.0` tag, which this change does not touch), so identifiers, stored data and spec wording can change without migration or compatibility work.

### Root cause, by business meaning

Every known flaky test depends on something it does not control. The issues fall into three classes:

| Class | What the test silently depends on | Issues |
|---|---|---|
| A. Time as a hidden input | two writes landing in different milliseconds; a run being fast enough | #203, #198, #255 (timer in the fake) |
| B. Unobservable readiness | the app or a fake having reached a state the test cannot see, so the test guesses with time | #132, #252, #255 |
| C. Shared OS resources | ports, file descriptors, CPU, in-process build state | #112, #163, #187, #225 |

One finding is a product defect, not only a test defect. Several specs order lists by "creation time then id" (see the requirements below), and ids are random UUIDs (`packages/contracts/src/system/id-generator.ts`). Two records created in the same millisecond therefore have no defined order, in production as well. #203 hit this, and its fix (#205, `CREATION_GAP_MS` sleep in `seed-projects.ts`) only avoided creating that tie.

### Evidence gathered for this brainstorm

- **#252, reproduced.** With the project's configuration (`workers: 1`) under heavy CPU load, `New messages control` failed 1 of 30 and 2 of 50 runs; it passed 25 of 25 with no load. Every failure had the same symptom. The posted message is in the list, but the `New messages` control never appears, so waiting longer cannot help. The app decides whether to follow a new message from the position it saw at the last scroll event (`use-chat-scroll.svelte.ts`, the `followsNew` effect). Under load, the scroll event of the user leaving the bottom has not been handled yet when the message arrives. The app therefore believes the user is still at the bottom and follows the message. This is class B, and it is a product race: the decision is made from a stale position, not the current one. The test's `toHaveCount(0)` check before posting passes at once, so it proves nothing about that state. (A first run with `--workers 4` also showed a slow dialog open and a message rendered twice. Those runs broke the shared fixture store, because one worker's `resetFixture` cleared another's data, so they are not counted as evidence.)
- **#255, not reproduced** locally (40 of 40 under load). The code confirms the race described in the issue. The fake ACP agent ends a `hold: "steer"` turn 10 ms after **any** steering request (`packages/session-pool/src/testing/fake-acp-agent.ts:298`), and the scenario steers twice: phase entry, then the signal. This is class A and B. The fake gives the test no way to say which event ends the turn.
- **Earlier fixes audited:**

| Issue | Fix | Root cause removed? |
|---|---|---|
| #203 | #205 seed sleep | No: the order tie remains in the product |
| #198 | #209 timeout 10 s + phase log | No: the slow phase is still unknown |
| #132 | #144 wait in one test | Partly: no shared readiness convention, #252 is the same class |
| #112 | #143 stub fetch | Yes for that test; no guard against reused freed ports |
| #163 | #189 loopback bind + `tests/repo/loopback-servers.test.ts` | Yes, with a guard for the whole class |
| #187 | #191 exec committed scripts | Yes in `pi-acp`; no guard elsewhere |
| #225 | #226 compile in a fresh process | Yes |

### Existing requirements involved

- `domain-contracts` / **IdGenerator port**: "The `system` entry SHALL provide a generator based on random UUIDs". **This change alters it**: system ids become ordered by creation within one running app.
- `domain-contracts` / **Clock port**, **Deterministic fakes**, **Fake control hooks**: kept. Fake control hooks gain explicit control over when a held turn ends, instead of timers.
- `project-settings` / listing projects ("ordered by creation time and then by id"), `change-lifecycle` / `listChanges` ("ordered by creation time then id"), `shaping` / `listShapings` and queued activation ("by open time, then id"), `forge-accounts` / listing connections ("by connection instant then reference"): wording kept. Their order becomes total because ids now follow creation order. Queued Shaping activation is the most important of these, because the order decides which Shaping runs first, not only how a list is shown.
- `session-pool` / **Turns and steering**: unchanged. Only the test fake changes.
- `ui-chat` / **Conversation** and its scenario **New messages control**: the behaviour is unchanged. It gets an explicit rule: whether a newly arrived message is followed depends on the view's position when the message arrives, not on the last handled scroll event.

### Goals

1. Every ordering that a spec promises is total and deterministic, in the product and not just in tests.
2. Test fakes, seeds and fixtures carry no meaning in timers or sleeps. Tests wait on observable signals, never on elapsed time.
3. Every class (A, B, C) has a repository guard, in the style of `tests/repo/loopback-servers.test.ts`, so a new test that reintroduces the pattern fails `bun run check`.
4. The known open issues (#252, #255) are fixed at the root. Earlier symptom fixes (#205 sleep, #209 raised timeout, #144 single-test wait) are replaced by root fixes.
5. A short process rule: every flaky issue is classified A, B or C, and its fix answers "what stops this class from coming back".

### Non-goals

- Changing product behaviour beyond the ordering guarantee and the chat follow rule above.
- Retry-based stabilisation (Playwright `retries`, `bun test --rerun`, CI re-run jobs). These hide flakiness and are an anti-goal.
- Rewriting the e2e or journey infrastructure, or changing #199's parallel worktree model.
- `pi-acp` protocol or release changes.

### Anti-goals (failure even if CI turns green)

- A fix that only raises a timeout or adds a sleep.
- A guard so broad that it blocks legitimate code and gets a lint exception on the first day.
- Fake determinism that diverges from how the real adapter behaves (for example, a fake that can end a turn in a way the real agent cannot).

## Alternatives Considered

### Alternative A: Keep fixing issue by issue
- **Approach**: fix #252 and #255 locally, as before.
- **Pros**: smallest diff, quickest green CI.
- **Cons**: the same classes keep producing new issues (the history shows a new one every one to two days). The product order tie stays.
- **Why not chosen**: this is the surface-level pattern the user explicitly rejected.

### Alternative B: Monotonic Clock for ordering ties
- **Approach**: the system `Clock` returns strictly increasing instants (`max(now, last + 1 ms)`), so `created_at` never ties within one app.
- **Pros**: no change to ids; list order stays "creation time then id".
- **Cons**: recorded times drift from the real time under bursts, and every time reader is affected, not only ordering.
- **Why not chosen**: it falsifies data to fix an ordering rule. UUIDv7 ids fix the tie-break without touching time.

### Alternative C: Sequence column per table
- **Approach**: add an autoincrement sequence to each ordered table and use it as the tie-breaker.
- **Pros**: strongest guarantee, independent of id format and process count.
- **Cons**: schema change on several tables, and every repository query must change.
- **Why not chosen**: one process mints every id (single-instance daemon, `app-daemon`), so time-ordered ids give the same guarantee with a one-line adapter change. It can be revisited if several writers ever exist.

### Alternative D: Retries and larger timeouts
- **Approach**: enable Playwright retries and `bun test` reruns, and raise default timeouts.
- **Pros**: CI goes green immediately.
- **Cons**: hides real defects. #252 alone hides a possible duplicate-message bug and a scroll-state race.
- **Why not chosen**: anti-goal.

## Agreed Approach

Class-based root fixes plus guards, in one change whose tasks run in this order:

1. **#255**: the fake ACP agent ends a held turn only on an explicit, named event chosen by the scenario, never on a timer. The acceptance test holds the turn until the signal is steered in.
2. **#252**: the chat decides whether to follow a new message from the view's position when the message arrives, so the test needs no extra wait and real users get the same guarantee.
3. **Total ordering**: system ids are time-ordered UUIDv7 (`Bun.randomUUIDv7()`, monotonic within one process), so "creation time then id" is a total order. The #205 seed sleep is removed.
4. **Guards**: repository invariant tests for the three classes (timers carrying meaning in fakes, seeds and test support; reused freed ports; write-then-exec; per-test timeout raises without a recorded reason).
5. **Earlier fixes**: #198's slow phase is found from the phase log and fixed, and the 10 s timeout returns to the default; #144's wait becomes the shared readiness convention.
6. **Process**: one `AGENTS.md` line that requires the A/B/C class and the class guard.

This follows Alternative A's scope on the open issues, but adds the class guards and the product ordering fix that A lacks. It chooses UUIDv7 over B and C for the reasons above.

## Key Decisions

- One change, with tasks ordered as above (user approved).
- Total ordering through time-ordered system ids (UUIDv7), not a monotonic clock or a sequence column (user approved, given no release yet).
- No retries, no blanket timeout raise (user: no surface fixes).
- Existing dev data needs no migration (no release yet). Old random ids stay valid ids.
- Process rule lives in `AGENTS.md` only (user approved; an issue template was proposed and then dropped as outside the scope of fixing the issues).
- Guards are repository tests under `tests/repo/`, like `loopback-servers.test.ts`, not new lint plugins. My call: it matches the one guard that already worked.

## Open Questions

- Mixed ids during development: lists of records created before the switch keep a random tie-break among themselves. This is accepted because there is no release; reset dev data if it matters.
- #198's slow phase is unknown until the phase log is read from a CI failure, or reproduced under load. Design decides how to get that evidence.
- `tests/e2e` uses `page.waitForTimeout` settle windows for negative checks ("nothing more happens"). Design decides whether these are a guard target or an accepted pattern with a recorded reason.
