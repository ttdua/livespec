## 1. Shared project id schema

Blocked by: none

- [ ] 1.1 Add `projectIdSchema` in `apps/web/src/lib/features/shell/schemas/project-id.schema.ts` with a unit test in `tests/web/shell/`
- [ ] 1.2 Use it in `attention.remote.ts` and `project.remote.ts`; existing shell tests stay green

## 2. Trace and idle proof on the compiled binary

Blocked by: none

- [ ] 2.1 Extend `tests/web/telemetry/remote-trace.test.ts` with `getItem` and `watchItems` spans (name `remote:<file>/<name>`, stream span ends with the stream)
- [ ] 2.2 Add `tests/web/live/idle-stream.test.ts`: hold `waitingForYou` and `watchItems` streams open past `IDLE_TIMEOUT_SECONDS`, then change the data and expect delivery on the same connection
- [ ] 2.3 Fix or list in `design.md` any deviation the tests find

## 3. Request-count proof for the dialog stack

Blocked by: none

- [ ] 3.1 Give the dev fixture source a related-row count per id and a `load` call counter; add a dev-only command and `tests/e2e/support/fixture.ts` helper to set it
- [ ] 3.2 Add `tests/e2e/request-count.e2e.ts`: open the dialog with 1 and with 20 related rows and assert equal remote requests and equal `load` calls
- [ ] 3.3 Fix or list in `design.md` any deviation the test finds
