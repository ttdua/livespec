## Why

Ten flaky-test issues in two weeks were each fixed one test at a time, and new ones keep appearing. They come from three causes: time used as a hidden input, readiness that tests cannot observe, and shared OS resources. One cause is also a product defect: lists promised "by creation time then id" have no defined order for records created in the same millisecond, because ids are random. Nothing is released yet, so ids and specs can change now with no migration. Fixing the causes and guarding each class stops the stream of new issues.

## What Changes

**System identifiers**
- From: the system `IdGenerator` mints random UUIDs.
- To: it mints time-ordered UUIDs (UUIDv7), and each id is greater than every earlier id from the same running app.
- Reason: "creation time then id" becomes a total order, for projects, changes, Shapings (including queued activation) and sessions.
- Impact: non-breaking for callers; ids keep the same format checks. Dev data created before the switch keeps random tie-breaks among itself (no release, no migration).

**Fake ACP agent held turns**
- From: a `hold: "steer"` turn ends 10 ms after any steering request.
- To: a held turn ends only on an explicit event the scenario names, such as a control `finish` or the steering request whose text it names.
- Reason: #255. A timer in a fake decides the outcome of the test.
- Impact: test-only; scenarios using `hold: "steer"` are rewritten.

**Chat conversation**
- From: whether a new message is followed depends on the last scroll event the app handled, which can be stale under load.
- To: whether a new message is followed depends on the view's position when the message arrives; a view away from the bottom raises `New messages` and does not move.
- Reason: #252, reproduced 2 of 50 times under load: the control never appeared because the app followed the message from a stale position.
- Impact: user-visible fix in the chat dialog.

**Test determinism guards** (new)
- Repository invariant tests in `tests/repo/` fail `bun run check` when test fakes, seeds or test support use timers or sleeps to carry meaning; when a test calls a port it has just freed; when a test writes a file and then executes it; or when a test raises its timeout without a recorded reason.
- Tests that need app readiness wait on an observable signal, not on time.

**Earlier symptom fixes replaced**
- #205: the seed's `CREATION_GAP_MS` sleep is removed; the order comes from ids.
- #209: the slow phase behind #198 is found and fixed, and the 10 s timeout is removed.
- #144: its single-test wait becomes the shared readiness convention.

**Flaky issue process**
- `AGENTS.md` gets a rule: every flaky issue names its class (time, readiness, shared resource), and its fix names the guard that stops the class. A GitHub issue template for flaky tests asks for both.

## Capabilities

### New Capabilities
- `test-determinism`: the repository rules that keep tests deterministic. Tests wait on signals instead of time, fakes and seeds carry no meaning in timers, test resources are isolated, timeout raises carry a reason, and the invariant tests enforce all of this.

### Modified Capabilities
- `domain-contracts`: the **IdGenerator port** requirement changes from random UUIDs to ids ordered by creation within one running app; **Fake control hooks** gains explicit control of when a held turn ends.
- `session-pool`: the `testing` entry's fake ACP agent ends a held turn only on an explicit, named event (the workspace requirement that describes the scriptable fake).
- `ui-chat`: the **Conversation** requirement states that following a new message is decided from the view's position when it arrives.
- `repo-scaffold`: **Contributor conventions** adds the flaky-issue rule to `AGENTS.md` and the flaky issue template.
- `ui-shell-dialogs`: **Keyboard shortcuts** marks the active dialog scope on `<html data-shortcuts-scope>`, the readiness signal for shortcut tests (#132/#144).
- `project-settings`: **Listing projects** states that projects created at the same instant list in creation order (#203).
- `shaping`: **Concurrency limit** gains a scenario: queued Shapings opened at the same instant activate in open order.
- `user-journeys`: **Seeding outside the agent** lists `seedClone` (already used) and lets a journey body call `releaseClone`, which replaces the timed `hold-at` clone behaviour.

## Impact

- `packages/contracts/src/system/id-generator.ts` (UUIDv7 via `Bun.randomUUIDv7()`; no new dependency).
- `packages/session-pool/src/testing/fake-acp-agent.ts` and the scenarios that use `hold: "steer"`; `tests/web/session-pool-acceptance.test.ts`.
- `apps/web/src/lib/features/chat/` (scroll state) and `tests/e2e/chat-live.e2e.ts`, `tests/e2e/support/`.
- `apps/web/src/lib/features/dev-fixture/server/seed-projects.ts` (sleep removed); `tests/web/dev-fixture/` (#209 timeout).
- New `tests/repo/` invariant tests; existing tests that break the new rules are fixed, not exempted.
- `AGENTS.md`, `.github/ISSUE_TEMPLATE/flaky-test.md`.
- No DB schema change, no public API or CLI change, no new dependency.
