## Context

Three server modules carry identical copies of `traced` (span plus `error.code` on refusal) and two carry `publishAfterCommit` (publish committed events, log failures). Both helpers import only types from `@livespec/contracts`. The contracts package has four entries; `tests/repo/contracts-guard.test.ts` enforces that non-`system`/`testing` modules import only package-relative modules, make no ambient calls, and that the root, `fakes` and `system` entries never reach `bun:test`.

## Goals / Non-Goals

**Goals:**
- One implementation and one test suite per helper, reachable as `@livespec/contracts/app`.
- `projects`, `inputs` and `model-pools` use it; local copies are deleted.

**Non-Goals:**
- Adopting `traced` in `durable-docs` or `references`.
- Changing helper signatures or behaviour, or moving any event delivery to the outbox.

## Decisions

- **New `app` entry over root, `system`, `store` or a new package.** Alternatives and reasons are in `brainstorm.md`; the deciding points: helpers depend only on contracts ports (dependency points inward), a separate entry keeps them out of what `domain/` imports, and `system` is reserved for adapters.
- **Source in `packages/contracts/src/app/`** (`traced.ts`, `publish.ts`, `index.ts`). It is outside `system/`, so the existing guard already holds it to package-relative imports and no ambient calls; no guard exception is needed.
- **Guard and entry tests cover the new entry.** `app/index.ts` joins the guard's entry list so `bun:test` stays unreachable from it, and the entries test imports from it.
- **Tests use small local recording doubles** (tracer, logger, bus) inside the contracts test files, since `projects`' `test-support.ts` cannot be imported from contracts.
- **Public contract:** `traced` and `publishAfterCommit` keep today's exact signatures; full shapes are in plan.md `Contracts`.

## Risks / Trade-offs

- [Contracts package grows beyond pure contracts] → the scope is pinned by spec to exactly two helpers on a separate entry; new helpers need a spec change.
- [Moving `publish.test.ts` loses coverage] → its case is carried into the new suite, plus handler-failure, success and empty-list cases.
