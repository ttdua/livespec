## Why

The shell and dialogs of `ui-shell-dialogs` shipped before the remote functions rules of `30-platform.md` §1b. Every `ui-*` change extends them, so their conformance must be proven before the first list screen builds on them. The files already pass the structure test, but nothing proves idle streams, tracing of the dialog functions, or a fixed request count per dialog.

## What Changes

**Conformance proof**
- From: only `waitingForYou` is traced in the compiled-binary test; idle survival is tested against a fake handler; no request-count test.
- To: the compiled-binary test also covers `watchItems` and `getItem` spans and a live stream held open past `IDLE_TIMEOUT_SECONDS`; an e2e test opens a dialog with 1 and with 20 related rows and compares remote requests and source `load` calls.
- Reason: §1b Transport and Proof.
- Impact: non-breaking; tests only.

**Shared project id schema**
- From: `waitingForYou` and `getProject` each build an inline `string()` schema.
- To: one `projectIdSchema` in `features/shell/schemas/` used by both.
- Reason: §1b says argument schemas used by several functions live in `schemas/`.
- Impact: non-breaking; no user-visible change.

Any deviation a new test finds is fixed or listed with its reason in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ui-shell-dialogs`: adds the requirements *Remote functions follow the platform rules* and *Dialog requests do not grow with related rows*; existing requirements keep their wording.

## Impact

- `apps/web/src/lib/features/shell/` (schema, two remote files), `features/dev-fixture/server/fixture-source.ts` and its remote (related-row count, dev only), `tests/web/telemetry/remote-trace.test.ts`, a new idle-stream test under `tests/web/`, a new e2e test under `tests/e2e/`, `tests/e2e/support/fixture.ts`.
- No new dependency, no schema or migration change, no public API change. Out of scope: new dialog kinds or screens, user-visible dialog behaviour.
