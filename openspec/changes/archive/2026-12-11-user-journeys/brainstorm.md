## Design Summary

Issue ttdua/livespec#120 is settled: scope, decisions and acceptance criteria are taken as given. This change adds a second UI suite, e2e Army, that states what the user can do as journeys. Each journey traces to exactly one spec scenario whose actor is the user (`WHEN the user …`) and is replayed in CI from a committed cache, without a model. Playwright keeps the technical checks and is not migrated.

Specified behaviour touched: the scenarios of `ui-shell-dialogs` (Project navigation, Dialog stack, Breadcrumb, Escape and Back close the top dialog, Draft answers persist, Deep links). The change does not alter any of those requirements; it adds a new capability, `user-journeys`.

Initial journeys (scenario ↔ journey, to be fixed as a matrix in the specs and tasks):

| Requirement | Scenarios covered |
|---|---|
| Project navigation | Default view is Changes; Switching views; Unknown project |
| Dialog stack, Breadcrumb | Related item stacks on top; Lower dialogs are inert; Crumbs list the stack; Crumb returns to a dialog |
| Escape and Back close the top dialog | Escape closes only the top; Back closes the top; Closing a deep-linked stack |
| Draft answers persist | Draft survives closing; Draft survives a reload |
| Deep links | Reloading a deep link reopens the stack |

Scenarios whose actor is not the user, or that need a menu the dev fixture does not render (Escape inside a menu), get no journey. Malformed project id is not in the approved list and is left out.

## Alternatives Considered

### Alternative A: Seed in a hook through the dev fixture remote functions
- **Approach**: a `beforeEach` calls the existing dev fixture remote functions (`seedProject`, `resetFixture`) from the page, as Playwright's `tests/e2e/support/fixture.ts` does.
- **Pros**: reuses code that exists; works before any UI can create a project; seeding is not an `agent.act` step, so it never enters the model or the cache and replay is unaffected.
- **Cons**: needs one explicit owner approval, because `e2e-army-testing` forbids `browser.evaluate` unless approved.
- **Why not chosen**: chosen (see Agreed Approach).

### Alternative B: Seed the data directory before the app starts
- **Approach**: a wrapper around `app.command` writes the store, then starts the dev server.
- **Pros**: no `evaluate`.
- **Cons**: project ids are random, so they must be passed to every journey; needs a new write path into the store outside the app.
- **Why not chosen**: more machinery for the same result, and it duplicates fixture logic.

### Alternative C: Skip journeys that need seeded data
- **Approach**: wait for `ui-connections-projects` to create projects through the UI.
- **Pros**: nothing simulated.
- **Cons**: drops journeys the issue approved (Project navigation, Draft) and the suite would not exist when later `ui-*` changes need it.
- **Why not chosen**: contradicts the approved scope.

## Agreed Approach

Alternative A. The owner approved it in the brainstorm, limited to seeding and reset: `browser.evaluate` is allowed only to call the dev fixture remote functions, never to operate the UI. Every user action stays an `agent.act`, and every result is checked with `expect`.

## Key Decisions

- Seeding approved as above (the owner's decision, this brainstorm).
- Browser: start on Lightpanda for all journeys. The overlay row of the `e2e-army-browser` table may affect the dialog journeys; this is verified during apply, not decided now. Escalation to Obscura and then Chrome headless shell happens only after `trace.md` rules out test and model errors, and the reason goes into `design.md`.
- Scenarios without a UI path today (for example the "Draft survives a reload" typing and wait) are still journeys; if a journey cannot be recorded for a reason other than the engine, stop and ask the owner rather than hand-write UI steps.

## Open Questions

None. The two questions in the issue are answered above (seeding approved; browser escalation is an apply-time check with a fixed rule).
