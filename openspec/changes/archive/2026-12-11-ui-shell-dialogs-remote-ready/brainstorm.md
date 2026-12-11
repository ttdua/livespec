## Design Summary

Issue ttdua/livespec#109 settles scope, so this brainstorm confirms the design and records what the audit of `main` found; it asks no open question.

**Audit of the five remote files against `30-platform.md` §1b** (`dialogs/remote/{item,draft}.remote.ts`, `shell/remote/{attention,project}.remote.ts`; `dev-fixture/remote/fixture.remote.ts` is dev-only test support and is not part of the deliverable):

| §1b rule | State on `main` | Action |
|---|---|---|
| Location, exports only remote functions, imported | `tests/repo/remote-files.test.ts` passes for all five | none |
| Valibot schema on every argument | all have one; `waitingForYou` and `getProject` use an inline `string()` for the project id | move the project id schema to `shell/schemas/` so both share it (a `.remote.ts` cannot export schemas) |
| Live queries yield versions or counts only | `watchItems` yields `{ref: version}`, `waitingForYou` a count | none |
| Live queries use the app scope, read `request.signal` first | both do | none |
| Idle stream survives (heartbeat, no idle timeout) | heartbeat is unit-tested against a fake handler only | add a compiled-binary test that holds a live stream open past `IDLE_TIMEOUT_SECONDS` |
| Tracing `remote:<file>/<name>` | the compiled-binary trace test covers `waitingForYou` only | extend it to `watchItems` and `getItem` |
| Writes declare what they changed | `saveDraft`/`clearDraft` use `.set()`; no dialog or shell mutation changes data behind a live query | none; recorded in `design.md` so later changes know the rule |
| No default invalidation | `command` is used for drafts, so nothing is invalidated by default | none |
| Request-count proof | missing | add the test below |

**Request-count proof.** The dev fixture item gets a related-row count (`fixture:<id>` keeps 2 rows by default; a test-only option sets N). A test renders the dialog stack for an item with 1 and with 20 related rows and asserts the same number of remote requests, and the same number of `DialogItemSource.load` calls. The related rows already travel inside `getItem`, so the expected outcome is equality with no production change; the test is the proof.

## Alternatives Considered

### Alternative A: Test-only hardening (chosen)
- **Approach**: keep the production design; add the missing conformance tests and the one shared schema.
- **Pros**: matches "dialog behaviour the user sees does not change"; smallest diff; audit shows the code already conforms.
- **Cons**: if the new tests find a real gap, production code changes in this change too.
- **Why not chosen**: n/a, chosen.

### Alternative B: Move related rows to `query.batch`
- **Approach**: `getItem` returns the item only; related rows load through a batch query.
- **Pros**: matches the §1b table row for per-row data.
- **Cons**: more requests per dialog, a behaviour and contract change, breaks the `ItemSource` contract other changes build on.
- **Why not chosen**: related rows are part of the item view, not per-row extra data; out of scope.

### Alternative C: Shorten the idle timeout for the idle test
- **Approach**: a test-only environment override of `IDLE_TIMEOUT_SECONDS`.
- **Pros**: fast test.
- **Cons**: adds a runtime config knob and no longer tests the shipped value.
- **Why not chosen**: the test should exercise the shipped binary and value.

## Agreed Approach

Alternative A. Conformance is proven by tests over the real compiled binary and the dev server; production code changes only where a test shows a deviation, and any deviation is either fixed or listed with its reason in `design.md`.

## Key Decisions

- Existing spec `ui-shell-dialogs` is modified, not replaced: its *Waiting-for-you badge* and *Dialog stack* requirements keep their wording; new requirements *Remote functions follow the platform rules* and *Dialog requests do not grow with related rows* are added. No user-visible requirement changes.
- The idle test runs against the compiled binary through the real `IDLE_TIMEOUT_SECONDS` plus a margin, accepting a slow (about 2 minute) test.
- The 1-vs-20 test counts remote requests at the browser and `load` calls at the source.

## Open Questions

None.
