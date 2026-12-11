# ui-shell-dialogs-remote-ready Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Prove the shell and dialog remote functions follow `30-platform.md` §1b and share the project id schema.

**Architecture:** Test-only hardening over the real compiled binary and the dev server; production code changes only for the shared schema and for a deviation a test finds.

**Tech Stack:** Bun test, Playwright, Valibot, SvelteKit remote functions.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `projectIdSchema` | new | `v.pipe(v.string(), v.minLength(1))` in `features/shell/schemas/project-id.schema.ts` | no |
| `FixtureSource.setRelated` | new | `setRelated(id: string, count: number): void` (dev only; rows `fixture:<id>-rel<n>`) | no |
| `FixtureSource.loads` | new | `loads(): number` (count of `load` calls since `reset`; dev only) | no |
| `fixtureLoads` | new | dev command, no argument, returns `number` (`FixtureSource.loads()`) | no |
| `setRelatedRows` | new | dev command `{ id: string, count: 0..50 }` in `fixture.remote.ts`, returns void | no |

---

## Task 1: Shared project id schema — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

Files: create `apps/web/src/lib/features/shell/schemas/project-id.schema.ts`, `tests/web/shell/project-id.schema.test.ts`; modify `apps/web/src/lib/features/shell/remote/attention.remote.ts`, `apps/web/src/lib/features/shell/remote/project.remote.ts`.

- [ ] **Step 1:** Write the failing test: empty string and non-string fail, `"p1"` passes (`bun test tests/web/shell/project-id.schema.test.ts`).
- [ ] **Step 2:** Create `projectIdSchema`; test passes.
- [ ] **Step 3:** Replace the inline `string()` in both remote files with it; run `bun test tests/web/shell tests/repo/remote-files.test.ts`.
- [ ] **Step 4:** Commit `refactor(web-ui): share the project id schema of shell remote functions`.

---

## Task 2: Trace and idle proof on the compiled binary — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Hard
**Blocked by:** none

Files: modify `tests/web/telemetry/remote-trace.test.ts`; create `tests/web/live/idle-stream.test.ts`; modify production files only if a deviation appears.

- [ ] **Step 1:** Extend the trace test: call `getItem` (unknown kind gives `null`) and open `watchItems` through `remoteUrl`; assert a `remote:src/lib/features/dialogs/remote/item.remote.ts/<name>` span each and the stream span ending on close. Run it, expect pass or a real finding.
- [ ] **Step 2:** Write `idle-stream.test.ts` with `builtServerDir`/`launchServer`: open `waitingForYou` for a project, read the first count, wait `IDLE_TIMEOUT_SECONDS * 1000 + 10_000` ms with the connection open, publish a `request.opened` event through the server's data path, expect the next value on the same connection; `setDefaultTimeout` above the wait.
- [ ] **Step 3:** Repeat for `watchItems` if the binary can change an item; otherwise assert heartbeats keep arriving across the idle period and record the reason in `design.md`.
- [ ] **Step 4:** On any failure, reproduce, fix with a test first or list the deviation in `design.md`; run `bun test tests/web/telemetry tests/web/live`.
- [ ] **Step 5:** Commit `test(web-ui): prove dialog traces and idle live streams on the binary`.

---

## Task 3: Request-count proof for the dialog stack — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** none

Files: modify `apps/web/src/lib/features/dev-fixture/server/fixture-source.ts`, `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts`, `tests/e2e/support/fixture.ts`, `tests/web/dev-fixture/fixture-source.test.ts`; create `tests/e2e/request-count.e2e.ts`.

- [ ] **Step 1:** Failing unit tests in `fixture-source.test.ts`: `setRelated(id, 20)` makes `load` return 20 `related.work` rows; `loads()` counts calls and resets with `reset`.
- [ ] **Step 2:** Implement `setRelated`, `loads` and the `setRelatedRows` command (validated by a Valibot object schema); default rows stay unchanged.
- [ ] **Step 3:** Add a `setRelatedRows` helper to `tests/e2e/support/fixture.ts`.
- [ ] **Step 4:** Write `request-count.e2e.ts`: for counts 1 and 20, reset, set rows, open `/?d=fixture:rc`, wait until the dialog and its rows are visible and the network is idle, record remote request count and `loads()`; assert both equal across the two runs.
- [ ] **Step 5:** On inequality, find the per-row request, fix with a test first or list it in `design.md`; run `bun run test:e2e`.
- [ ] **Step 6:** Commit `test(web-ui): prove a dialog makes the same requests for 1 and 20 related rows`.

---

## Scenario → test

- Idle live stream stays open → `tests/web/live/idle-stream.test.ts`
- Dialog calls are traced → `tests/web/telemetry/remote-trace.test.ts` (`getItem`, `watchItems` cases)
- Shared project id schema → `tests/web/shell/project-id.schema.test.ts` plus `tests/repo/remote-files.test.ts`
- One and twenty related rows → `tests/e2e/request-count.e2e.ts`
