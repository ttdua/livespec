## Context

`AppSettingsDeps` is `Omit<ProjectServiceDeps, "bus" | "ids">`, so the service cannot publish. Usage settings already publish their event with `publishAfterCommit` from `@livespec/contracts/app` (`packages/usage/src/server/changed-event.ts`). The transaction's unit of work only records `DomainEvent`s (project events), not app events.

## Goals / Non-Goals

**Goals:**
- One `app.settings-changed { version, changed }` per stored change, after commit.

**Non-Goals:**
- Project settings, `ensure` (it stores version 1 with no change), and any subscriber or UI.

## Decisions

- **Publish directly after `transact`, not through the unit-of-work outbox.** The outbox is typed for `DomainEvent`; `app.settings-changed` is an `AppEvent`. This is the pattern `usage.settings-changed` uses. Alternative: widen the outbox type; rejected as a larger cross-package change for no gain.
- **`AppSettingsDeps` becomes `ProjectServiceDeps`.** The service needs `bus`, `ids` and `clock`; `createProjectService` takes the same shape.
- **`changed` comes from the history entry** of the stored version (the dotted paths, e.g. `limits.totalSessions`), so the event and history agree.
- **No event for refused or no-op changes**: the event is built only when the decision is a stored change.
- **A publish failure does not fail the change**, as `publishAfterCommit` logs and absorbs subscriber errors.

## Risks / Trade-offs

- Event lost if the process dies between commit and publish → accepted, same as `usage.settings-changed`; screens refetch on load.
