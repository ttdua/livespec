## Design Summary

Issue ttdua/livespec#106 settles the design; there are no open questions. `AppSettingsService.change` today publishes nothing because `AppSettingsDeps` omits the bus and ids. After this change, a successful change publishes one `app.settings-changed { version, changed }` after commit, so a screen showing app settings can follow a change made in another tab or by the application (`30-platform.md` §1b). The composition root passes the bus.

Existing requirements involved (`project-settings`):
- **Changing app settings** says the change "SHALL publish no domain event". This change alters that requirement.
- **Settings validation with field paths** already says a refused input publishes no event; it stays as is.
- **Settings history** defines the dotted changed paths that become `changed`.

The `app.settings-changed` type already exists in the app event catalog (`app-events`, #105).

## Alternatives Considered

### Alternative A: Publish from `change` after commit, as project settings do
- **Approach**: Add bus and ids to the app settings deps; `change` publishes after the transaction commits.
- **Pros**: Same pattern as `project.settings-changed`; no new concept.
- **Cons**: Adds two dependencies to the service.
- **Why not chosen**: Chosen.

### Alternative B: Publish from the web layer after calling the service
- **Approach**: The remote function publishes the event.
- **Pros**: The service stays unchanged.
- **Cons**: Changes made by the application would not publish; the rule is lost when another caller appears.
- **Why not chosen**: Fails "or by the application".

## Agreed Approach

Alternative A. Published after commit, only for a stored change.

## Key Decisions

- A successful change publishes exactly one `app.settings-changed` with the new version and the changed field names.
- A refused change (invalid, conflict) publishes nothing; a no-op change (equal values) also publishes nothing, as it stores nothing.
- Project settings are out of scope.

## Open Questions

None.
