## Why

App settings changes publish nothing, so a screen showing app settings cannot follow a change made in another tab or by the application. Project settings already publish `project.settings-changed`, and the `app.settings-changed` event type exists since `app-events` (#105). The app settings screens (`ui-settings-library`, #64) need this live signal first.

## What Changes

**Changing app settings**
- From: a change publishes no domain event.
- To: a stored change publishes one `app.settings-changed` with the new version and the changed field names after commit; refused and no-op changes publish nothing.
- Reason: screens must follow changes live (`30-platform.md` §1b).
- Impact: non-breaking; the composition root passes the event bus and id generator to the app settings service.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `project-settings`: the requirement "Changing app settings" now publishes `app.settings-changed` instead of no event.

## Impact

- `packages/projects/src/server/app-settings-service.ts` and its tests, `test-support.ts`.
- `apps/web/src/lib/server/composition/wire.ts` (bus and ids for the app settings service).
- No new dependency, no schema or public API change beyond the extra deps.
