## 1. Shared helpers in `@livespec/contracts/app`

Blocked by: none

- [x] 1.1 Add failing tests `packages/contracts/src/app/traced.test.ts` (refusal sets `error.code`, success sets none) and `packages/contracts/src/app/publish.test.ts` (rejected publish, handler failure, empty events)
- [x] 1.2 Add `packages/contracts/src/app/traced.ts`, `publish.ts` and `index.ts` with today's implementation; add the `./app` export to `packages/contracts/package.json`
- [x] 1.3 Extend `tests/repo/contracts-guard.test.ts` entry list with `app/index.ts` and `tests/repo/contracts-entries.test.ts` with an `app` import and a root-entry check that `traced`/`publishAfterCommit` are absent

## 2. Switch modules to the shared helpers

Blocked by: 1

- [x] 2.1 `packages/projects`: import `traced`/`publishAfterCommit` from `@livespec/contracts/app` in `project-service.ts` and `app-settings-service.ts`; delete `traced.ts`, `publish.ts` and `publish.test.ts`
- [x] 2.2 `packages/inputs`: import from `@livespec/contracts/app` in `enqueue.ts`, `routing-log.ts`, `input-queue.ts`, `transfer.ts`, `deliver.ts`; delete `traced.ts` and `publish.ts`
- [x] 2.3 `packages/model-pools`: import `traced` from `@livespec/contracts/app` in `pools/orchestrator-pool.ts`, `pools/agent-pool.ts`, `pools/model-edits.ts`; delete `server/traced.ts`
- [x] 2.4 Confirm no copy remains (`rg "function traced|function publishAfterCommit" packages`) and `bun run check` passes
