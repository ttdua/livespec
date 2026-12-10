# Publish app settings changes Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** `AppSettingsService.change` publishes `app.settings-changed { version, changed }` after commit.

**Architecture:** The service takes the full `ProjectServiceDeps` and publishes after `transact` with `publishAfterCommit`, as `usage` does for `usage.settings-changed`. The composition root passes `bus` and `ids`.

**Tech Stack:** TypeScript, Bun test, Kysely/SQLite, `@livespec/contracts`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AppSettingsDeps` | modified | `ProjectServiceDeps` (was `Omit<ProjectServiceDeps, "bus" \| "ids">`) | yes |
| `app.settings-changed` payload | unchanged | `{ version: number; changed: readonly string[] }` (exists in `app-catalog.ts`) | yes |

---

## Task 1: Publish app settings changes — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Easy
**Blocked by:** none

Files: modify `packages/projects/src/server/app-settings-service.ts`, `packages/projects/src/server/app-settings-service.test.ts`, `apps/web/src/lib/server/composition/wire.ts`. (`test-support.ts` already passes bus and ids.)

- [ ] **Step 1:** In `app-settings-service.test.ts` replace "publishes no event" with: a stored change (`totalSessions` 12, version 1) leaves `s.bus.published` with one event of type `app.settings-changed`, payload `{ version: 2, changed: ["limits.totalSessions"] }`; a refused change (relative `projectsRoot`) and a stale-version change publish nothing; an equal-values change publishes nothing.
- [ ] **Step 2:** Run `bun test packages/projects/src/server/app-settings-service.test.ts`; expect the stored-change test to fail.
- [ ] **Step 3:** In `app-settings-service.ts` set `export type AppSettingsDeps = ProjectServiceDeps;`. In `changeSettings`, return the history entry's `changed` next to the value from the transaction when a change is stored (e.g. `ok({ settings: next, changed: history.changed })` internally, mapped back to `Versioned` for the caller), and after `transact` publish with `publishAfterCommit(deps.bus, [event], deps.logger)` where `event = { id: deps.ids.next("event"), type: "app.settings-changed", occurredAt: deps.clock.now(), payload: { version: next.version, changed } }`. Publish only when the result is ok and a change was stored.
- [ ] **Step 4:** Run the test file again; expect pass.
- [ ] **Step 5:** In `wire.ts` add `ids: r.resolve(IdGeneratorToken)` and `bus: r.resolve(EventBusToken)` to `createAppSettingsService`.
- [ ] **Step 6:** Run `bun run check`; expect pass.
- [ ] **Step 7:** Commit: `feat(projects): publish app.settings-changed`.

---

## Scenario → test

- Relative projects root is refused → existing "relative projects root is refused"
- Shaping limit above the total is refused → existing "shaping limit above the total is refused"
- Limit change stores a new version → existing "limit change stores a new version"
- Stored change publishes one event → new "stored change publishes app.settings-changed"
- Refused change publishes nothing → new "refused and stale changes publish nothing"
- Unchanged values publish nothing → new "unchanged values publish nothing"
