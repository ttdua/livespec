# Verification Report

**Change**: `deterministic-ordering-and-tests`
**Verified at**: `2026-12-19 21:50`
**Iteration**: `2`
**Verifier**: parent session (fresh gate, e2e, journeys, load and parallel runs, mutation checks) plus `superspec.verifier` (independent read-only evidence for checks 1–6 and a targeted fresh `bun test`)

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate deterministic-ordering-and-tests --strict
Change 'deterministic-ordering-and-tests' is valid
exit 0
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

26 ticked, 0 open (`grep -c "\- \[x\]"` = 26, `grep -c "\- \[ \]"` = 0; apply instruction progress `{"total":26,"complete":26,"remaining":0}`).

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (no REMOVED requirement)
- [x] RENAMED: not applicable (no RENAMED requirement)

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| test-determinism / Fakes, seeds and fixtures carry no meaning in timers | ADDED | Pass | `apps/web/src/lib/features/dev-fixture/server/fixture-clock.ts` (`createFixtureClock(base = Date.now)`, `advance`); `board-seed-ports.ts:79` `tick: async () => handles.clock.advance(TICK_MS)`; `seed-projects.ts` has no sleep; `dev-fixture/schemas/seed.ts:53,56` (no `hold-at`); `git-fixture.ts` `pauseAt` has no timer; grep `setTimeout\|setInterval\|sleep(` under `dev-fixture/` → 0 |
| test-determinism / Tests wait on observable signals | ADDED | Pass | `tests/e2e/support/fixture.ts:123` `whenShortcutScope`; `tests/e2e/live.e2e.ts:109` single press, no `toPass` |
| test-determinism / Negative checks use a named quiet window | ADDED | Pass | `tests/e2e/support/quiet.ts` is the only `waitForTimeout` site (grep outside it → 0); `live.e2e.ts:171,180,189` and the other e2e specs use `quietFor` |
| test-determinism / Test determinism guards | ADDED | Pass | `tests/repo/determinism-scan.ts`, `source-tokens.ts`, `timer-allow-list.ts`, `timeout-baseline.json`; rules R1–R5 in `tests/repo/test-determinism.test.ts:262-304` |
| domain-contracts / IdGenerator port | MODIFIED | Pass | `packages/contracts/src/system/id-generator.ts:6-7` `idOf(kind, Bun.randomUUIDv7())` |
| domain-contracts / Fake control hooks | MODIFIED | Pass | `packages/session-pool/src/testing/fake-acp-agent.ts:53` (`hold: true \| { steer }`), `:112`, `:403-408` (`pendingEnd` tied to its turn, cleared on cancel), `:324` `answersRequest`; the only remaining timer is the control-file poll at `:182` |
| session-pool / Session pool package | MODIFIED | Pass | same fake; refusal path `fake-acp-agent.ts:421` (`invalid fake agent scenario at …`, exit 2) |
| ui-chat / Conversation | MODIFIED | Pass | `apps/web/src/lib/features/chat/domain/scroll.ts` `followsArrival` (anchor rule; `followedId === undefined` follows; missing anchor does not); `hooks/use-chat-scroll.svelte.ts:44-55` reads both rects synchronously in one `$effect`, no `$effect.pre`, no timer |
| ui-shell-dialogs / Keyboard shortcuts | MODIFIED | Pass | `apps/web/src/lib/shared/utils/shortcuts.ts:103` `activeScopeMark`; `shared/hooks/use-shortcuts.svelte.ts:29-34` mark effect with teardown removal |
| project-settings / Listing projects | MODIFIED | Pass | ordering from time-ordered ids (`id-generator.ts:6-7`), repository unchanged (`created_at`, then `id`) |
| shaping / Concurrency limit | MODIFIED | Pass | queued activation "by open time, then id" with time-ordered ids; test `packages/shapings/src/server/commands.test.ts:781` |
| user-journeys / Seeding outside the agent | MODIFIED | Pass | `tests/journeys/connections-projects.journey.ts:410,422` (`pause-at:40`, `releaseClone` from the body); `tests/journeys/support/seed.ts:101,121`; `tests/repo/journeys-check.ts:6-13` |
| repo-scaffold / Contributor conventions | MODIFIED | Pass | `AGENTS.md:45` flaky test rule names the three classes and `tests/repo/test-determinism.test.ts`; `.github/ISSUE_TEMPLATE/` absent (dropped in iteration 2) |

Removed leftovers (grep excluding `openspec/`, `.e2e/`, `node_modules`, `.git`): `followsNew` 0, `CREATION_GAP_MS` 0, `COMPOSE_HEAVY_TIMEOUT_MS` 0, `SETTLE_MS` 0; `hold-at` only in its refusal assertion (`tests/web/dev-fixture/fixture-modes.test.ts:177`); `hold: "steer"` only in the refusal fixture (`packages/session-pool/src/acp/fixtures.test.ts:127`).

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` (typecheck, lint, format:check, `bun test`, build), cwd `/Users/naicoi/Projects/oss/livespec.deterministic-ordering-and-tests`, HEAD `e884ecb9`
**Result**: exit 0; `bun test` 7756 pass, 4 skip (opt-in real-agent smoke), 0 fail

Additional fresh runs in this verify:

| Command | Result |
|---|---|
| `bun run test:e2e` (all Playwright, port 4399) | exit 0, 171 passed |
| `bun run test:journeys:replay` | exit 0, 26 files, 171 passed, 218 cache entries replayed |
| `bun test tests/web/session-pool-acceptance.test.ts -t "Input reaches a running session" --rerun-each 50` beside `bun test packages/session-pool packages/contracts` | 50 pass, 0 fail; parallel run 773 pass, 0 fail (#255 acceptance) |
| `bun run test:e2e tests/e2e/chat-live.e2e.ts -g "New messages control" --repeat-each 50` with every core busy (`yes` × `hw.ncpu`) | 50 passed (#252; before the change 48/50) |
| `bun run test:e2e` in this worktree beside `LIVESPEC_E2E_PORT=4500 bun run test:e2e` in a second worktree (`--verify-b`, same HEAD), 5 times | 5 of 5 runs: both 171 passed (#252 acceptance) |
| Mutation: append a `setTimeout` to the session-pool fake / a bare `waitForTimeout` to `board-live.e2e.ts` / a 20 000 ms test timeout to `chat-view.test.ts`, then `bun test tests/repo/test-determinism.test.ts` | each 1 fail; files restored, tree clean |
| Independent verifier: `bun test tests/repo packages/contracts packages/session-pool packages/projects packages/shapings tests/web/chat tests/web/shared tests/web/dev-fixture tests/web/session-pool-acceptance.test.ts` | 1762 pass, 4 skip, 0 fail |

58 scenarios in the 9 delta specs. Every new or changed scenario maps to a test named in `plan.md` "Scenario → test" (checked by a script: each scenario name found in the plan, except the carried-over baseline scenarios below, which map to existing tests).

| Scenario | Test |
|---|---|
| test-determinism / Seeded rows keep their order | `tests/web/dev-fixture/fixture-modes.test.ts` "seeded projects created in the same instant list in seed order" and the `ordering` scenario seeded twice on a frozen clock |
| test-determinism / A paused clone resumes on release only | `tests/web/dev-fixture/git-fixture.test.ts:99` "pause-at:40 stays paused until released" |
| test-determinism / Timed hold is refused | `fixture-modes.test.ts:177` |
| test-determinism / Shortcut test presses once | `tests/e2e/live.e2e.ts` "top dialog scope only" |
| test-determinism / Bare wait is refused, The helper may wait, New meaning-carrying timer is refused, Write then exec is refused, Freed port is refused, Unexplained timeout raise is refused, Stale baseline entry is refused, Fixture modes run at the default timeout | `tests/repo/test-determinism.test.ts` scan unit cases plus rules R1–R5 |
| domain-contracts / System ids follow creation order | `packages/contracts/src/system/system.test.ts:13` |
| domain-contracts / Held turn waits for its control | `packages/contracts/src/testing/agent-session.ts:98` (both subjects) |
| domain-contracts / Ids are unique and valid, Sequential ids are predictable, Forge checks…, Decider failures…, Delivered Inputs…, Clone progress…, Clone can be held for a cancel | existing contracts tests (unchanged, in the 7756) |
| session-pool / Held turn ends on the named steer only | `packages/session-pool/src/acp/turns.test.ts:57` |
| session-pool / Old hold form is refused | `packages/session-pool/src/acp/fixtures.test.ts:122` |
| session-pool / Adapter passes the port contract, Repositories agree | existing contract and repository tests |
| ui-chat / Message arrives right after the user scrolls up | `tests/e2e/chat-live.e2e.ts` (fails on the old hook) + `tests/web/chat/chat-view.test.ts` away-from-bottom case |
| ui-chat / View at the bottom follows | `chat-live.e2e.ts` + `chat-view.test.ts` at-bottom case |
| ui-chat / First message of an empty chat follows | `chat-live.e2e.ts` + `chat-view.test.ts` empty-chat case |
| ui-chat / New messages control, New message arrives live, Older messages load on scroll | `chat-live.e2e.ts` existing tests |
| ui-shell-dialogs / Active scope is marked, Scope mark is removed | `tests/web/shared/shortcuts.test.ts:98` + `live.e2e.ts` removal check |
| ui-shell-dialogs / Top dialog scope only, Typing does not trigger shortcuts, Duplicate binding | `live.e2e.ts`, existing shortcut tests |
| project-settings / Projects created in the same instant | `packages/projects/src/server/project-service.test.ts:419` |
| project-settings / Projects are listed in creation order, Empty list | existing `packages/projects` tests |
| shaping / Queued Shapings opened in the same instant activate in open order | `packages/shapings/src/server/commands.test.ts:781` |
| shaping / The third Shaping is queued, Declining frees a place, Activation rolls back with its decline, Activation in another project, A new Shaping does not overtake a queued one, Lowering the limit keeps active Shapings, Raising the limit activates queued Shapings | existing `commands.test.ts:112,134,145,158,171,181,193` |
| user-journeys / Clone progress is held by the fixture | `tests/journeys/connections-projects.journey.ts` "Clone progress and Cancel / Progress is shown" (replayed) |
| user-journeys / Seed does not operate the UI, Usage/Settings/Waiting requests/Chat seeded through the fixture | existing journeys and `tests/repo/journeys.test.ts` seed checker |
| repo-scaffold / Flaky test rule | `tests/repo/agents-md.test.ts:41` |
| repo-scaffold / Generated and local files stay untracked, Example env file is not ignored, AGENTS.md names the commands, AGENTS.md names layout and conventions | existing `tests/repo` tests |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Contract (plan.md) / deviation (apply.md) | Result | Compared with |
|---|---|---|
| `systemIdGenerator` | Matched | `packages/contracts/src/system/id-generator.ts:6-7` |
| `FakeAcpTurn.hold` | Matched (`"steer"` literal removed) | `fake-acp-agent.ts:53` |
| `followsArrival` (deviation: anchor rule, empty chat follows) | Matched | `chat/domain/scroll.ts`, `use-chat-scroll.svelte.ts:50` |
| `<html data-shortcuts-scope>` | Matched | `use-shortcuts.svelte.ts:29-34` |
| `activeScopeMark` | Matched | `shared/utils/shortcuts.ts:103` |
| `FixtureClock` (deviation: optional `base`, no `reset`) | Matched | `dev-fixture/server/fixture-clock.ts` |
| `DevAdapters.adapters()` `clock`, `composeApp` `deps.clock` | Matched; product default `systemClock` | `apps/web/src/dev/dev-extensions.ts:36`, `compose.ts:177,259`, `hooks.server.ts:25,44`, `handles.ts:117,160` |
| clone behaviour schema | Matched (`hold-at` removed) | `dev-fixture/schemas/seed.ts:53,56` |
| `quietFor` | Matched | `tests/e2e/support/quiet.ts` |
| `tests/repo/timeout-baseline.json` (deviation: one pre-existing `idle-stream` entry) | Matched; no `fixture-modes` entry | `tests/repo/timeout-baseline.json` |
| R1 allow-list (deviation: file + line + count + reason; added entries) | Matched; a new timer in an allow-listed file fails (mutation check) | `tests/repo/timer-allow-list.ts` |
| `timeoutOverrides` R4 forms (deviation) | Matched (mutation check) | `tests/repo/determinism-scan.ts` |
| R5 raw timers in e2e specs (deviation) | Matched; `projects.e2e.ts`, `binary.e2e.ts` off raw timers | `determinism-scan.ts`, `tests/e2e/projects.e2e.ts`, `tests/e2e/binary.e2e.ts` |
| Fake agent malformed-scenario message (deviation) | Matched | `fake-acp-agent.ts:421` |

Design D1–D9: D1 UUIDv7, D2 seed clock without waits, D3 named steer ending after the answer is written, D4 anchor on the previous newest message (revised in apply), D5 readiness marker after binding, D6 guards R1–R5, D7 `quietFor`, D8 no compose-heavy timeout (seed steps measured under load), D9 `AGENTS.md` rule only — all consistent with the code above.

**Drift warnings** (non-blocking):

- None

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty before writing this receipt)

**Commit range**: `60e69072..e884ecb9` (42 commits, lane merges included; this receipt commit follows)

---

## Overall Decision

- [x] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS
- [ ] FAIL

**Issues**:

- CRITICAL: none
- WARNING: none
- SUGGESTION: a second worktree created by `wt` copies ignored build output (`apps/web/build`) from its source; the Playwright `binary` project then serves a stale binary until `bun run build` runs in that worktree. This is local environment state, not this change, but it explains a false failure seen while preparing the parallel run (fixed by building; not counted above).

**Next step**:

Run `/opsx-continue deterministic-ordering-and-tests` with `/Users/naicoi/Projects/oss/livespec.deterministic-ordering-and-tests` as the working directory to create the finalize artifact, then `/opsx-archive`.
