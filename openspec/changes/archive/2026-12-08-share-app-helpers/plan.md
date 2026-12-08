# Share App Helpers Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** One tested implementation of `traced` and `publishAfterCommit` in `@livespec/contracts/app`, used by `projects`, `inputs` and `model-pools`, with their local copies deleted.

**Architecture:** A new `packages/contracts/src/app/` folder behind a fifth package entry `./app`. It imports only package-relative modules, so the existing contracts guard applies unchanged; the guard's entry list and the entries test learn the new entry. Module callers change only their import path.

**Tech Stack:** Bun workspace, TypeScript, `bun:test`, `oxlint`, `oxfmt`.

## Global Constraints

- `@livespec/contracts` declares no `dependencies`; `app/` imports only package-relative modules and makes no ambient calls (clock, random, `Bun.`).
- The root entry `@livespec/contracts` must not export `traced` or `publishAfterCommit`.
- Signatures and behaviour stay exactly as in today's copies (see Contracts); warning messages are `event publish failed` and `event handler failed`.
- English for code and commits; Bun only; `bun run check` is the gate.

## Review Focus

- Root re-export by accident (`export *` from `app/` in `src/index.ts`) → pinned by the root-entry test in Task 1.
- A module still importing a deleted local copy → caught by `bun run typecheck` in Task 2.
- `publish` rejecting with a non-`Error` value → logged unchanged as `error`; the rejected-publish test uses an `Error`, behaviour does not depend on it.
- Several handler failures in one report → one warning each; covered by iterating `report.failures` (test uses one, the loop is unchanged code).
- `bun:test` reachable from `app/` via a shared test double → test doubles live in `*.test.ts` files only; guard entry test in Task 1.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `@livespec/contracts/app` entry | new | `package.json` `exports["./app"] = "./src/app/index.ts"`; exports exactly `traced`, `publishAfterCommit` | yes |
| `traced` | new (moved) | `traced<T, C extends string>(tracer: Tracer, name: string, attributes: SpanAttributes, fn: (span: Span) => Promise<Result<T, DomainError<C>>>): Promise<Result<T, DomainError<C>>>` | yes |
| `publishAfterCommit` | new (moved) | `publishAfterCommit(bus: EventBus, events: readonly DomainEvent[], logger: Logger): Promise<void>` | yes |

---

## Task 1: Shared helpers in `@livespec/contracts/app` — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/contracts/src/app/traced.ts`, `packages/contracts/src/app/publish.ts`, `packages/contracts/src/app/index.ts`
- Test: `packages/contracts/src/app/traced.test.ts`, `packages/contracts/src/app/publish.test.ts`
- Modify: `packages/contracts/package.json`, `tests/repo/contracts-guard.test.ts`, `tests/repo/contracts-entries.test.ts`

**Interfaces:**
- Produces: `traced`, `publishAfterCommit` from `@livespec/contracts/app` (Contracts).

- [ ] **Step 1: Write failing tests.** Test doubles are local to each test file: a recording tracer (`span(name, fn, attributes)` records `{ name, attributes }` and passes a span whose `setAttribute` writes into it) and a recording logger (spread `noopLogger` from `../ports/logger/fake.ts`, record `warn(msg, fields)`).
  - `traced.test.ts`
    - `"a refusal is recorded as error.code"`: `fn` resolves `err(domainError("not-found", "x"))`; expect the returned result equal to it, one span named as passed with the passed attributes, and `attributes["error.code"] === "not-found"`.
    - `"a success sets no error code"`: `fn` resolves `ok(1)`; expect result `ok(1)` and no `error.code` key.
    - `"a thrown error passes through"`: `fn` rejects `new Error("boom")`; expect `traced(...)` to reject with that error and no `error.code` key.
  - `publish.test.ts`
    - `"a rejecting bus is logged as one warning and never thrown"`: carried over from `packages/projects/src/server/publish.test.ts`; expect one warn `event publish failed` with `fields.eventIds` `["e1"]` and `fields.error` the rejection error.
    - `"a failing handler is logged and never thrown"`: `InMemoryEventBus` from `../events/fake.ts` with a `"*"` subscriber that throws `boom`; expect one warn `event handler failed` with `fields.eventId` `"e1"` and `fields.error` the thrown error.
    - `"a clean publish logs nothing"`: `InMemoryEventBus` with a no-op subscriber; expect `bus.published` to have length 1 and no warns.
    - `"no events publish nothing"`: bus whose `publish` counts calls; expect 0 calls and no logs.
- [ ] **Step 2: Run** `bun test packages/contracts/src/app` → FAIL (modules missing).
- [ ] **Step 3: Implement** `app/traced.ts` and `app/publish.ts` with the Contracts signatures, moving today's bodies from `packages/projects/src/server/{traced,publish}.ts` and changing only imports to package-relative paths (`../kernel/...`, `../ports/...`, `../events/...`). `app/index.ts` re-exports both. Add `"./app": "./src/app/index.ts"` to `packages/contracts/package.json` exports.
- [ ] **Step 4: Run** `bun test packages/contracts/src/app` → PASS.
- [ ] **Step 5: Extend repo tests.** In `tests/repo/contracts-guard.test.ts` add `"app/index.ts"` to `ENTRIES`. In `tests/repo/contracts-entries.test.ts` import `traced`, `publishAfterCommit` from `@livespec/contracts/app` and add `test("app helpers stay off the root entry")`: `import * as root from "@livespec/contracts"`; expect `"traced" in root` and `"publishAfterCommit" in root` both false; `import * as app from "@livespec/contracts/app"` and expect `Object.keys(app).sort()` to equal `["publishAfterCommit", "traced"]`.
- [ ] **Step 6: Run** `bun test tests/repo/contracts-guard.test.ts tests/repo/contracts-entries.test.ts` → PASS.
- [ ] **Step 7: Commit** `feat(contracts): add app entry with traced and publishAfterCommit`.

---

## Task 2: Switch modules to the shared helpers — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Modify: `packages/projects/src/server/project-service.ts`, `packages/projects/src/server/app-settings-service.ts`, `packages/inputs/src/server/{enqueue,routing-log,input-queue,transfer,deliver}.ts`, `packages/model-pools/src/server/pools/{orchestrator-pool,agent-pool,model-edits}.ts`
- Delete: `packages/projects/src/server/{traced,publish,publish.test}.ts`, `packages/inputs/src/server/{traced,publish}.ts`, `packages/model-pools/src/server/traced.ts`

**Interfaces:**
- Consumes: `traced`, `publishAfterCommit` from `@livespec/contracts/app` (Task 1).

- [ ] **Step 1:** Replace each `./traced.ts` / `../traced.ts` / `./publish.ts` import with `@livespec/contracts/app`, then delete the local files listed above.
- [ ] **Step 2: Run** `rg -n "function traced|function publishAfterCommit|traced\.ts|publish\.ts" packages --glob '!node_modules'` → only `packages/contracts/src/app/` hits.
- [ ] **Step 3: Run** `bun test packages/projects packages/inputs packages/model-pools` → PASS (existing service tests cover the call sites unchanged).
- [ ] **Step 4: Run** `bun run check` → all five steps pass.
- [ ] **Step 5: Commit** `refactor: use shared traced and publishAfterCommit from contracts (#88)`.

---

## Scenario → test

- Entry points resolve → `tests/repo/contracts-entries.test.ts` (imports from all five entries) + `bun run check`
- No dependencies declared → existing check in `tests/repo` on `packages/contracts/package.json` (unchanged)
- Test runner stays out of production entries → `tests/repo/contracts-guard.test.ts` "entries never reach bun:test" with `app/index.ts` in `ENTRIES`
- Helpers stay off the root entry → `tests/repo/contracts-entries.test.ts` "app helpers stay off the root entry"
- Refusal is recorded on the span → `packages/contracts/src/app/traced.test.ts` "a refusal is recorded as error.code"
- Success sets no error code → `traced.test.ts` "a success sets no error code"
- Thrown errors pass through → `traced.test.ts` "a thrown error passes through"
- Clean publish logs nothing → `publish.test.ts` "a clean publish logs nothing"
- Rejected publish is logged, not thrown → `publish.test.ts` "a rejecting bus is logged as one warning and never thrown"
- Handler failure is logged, not thrown → `publish.test.ts` "a failing handler is logged and never thrown"
- Empty events are not published → `publish.test.ts` "no events publish nothing"
