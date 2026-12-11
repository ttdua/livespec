## Context

Audit of the five remote files (`dialogs/remote/{item,draft}`, `shell/remote/{attention,project}`) against `30-platform.md` §1b: location, exports and imports pass `tests/repo/remote-files.test.ts`; all arguments have Valibot schemas; live queries yield versions or counts, resolve from the app scope and read `request.signal` before the first await; `saveDraft`/`clearDraft` use `.set()`. No shell or dialog mutation changes data behind a live query, so no `reconnect` or `requested` is needed and no default invalidation is relied on (drafts are `command`s, which invalidate nothing). Heartbeat (`withStreamHeartbeat`) and `idleTimeout: 120` exist and are unit-tested only.

## Goals / Non-Goals

**Goals:**
- Prove §1b on the compiled binary and the dev server; share the project id schema.
- Record deviations found, fixed or listed with a reason.

**Non-Goals:**
- New dialog kinds, screens or user-visible behaviour; moving related rows out of `getItem`.

## Decisions

- **Idle test uses the shipped value.** The test starts the compiled binary, opens `waitingForYou` and `watchItems` streams, waits `IDLE_TIMEOUT_SECONDS` plus a margin, then triggers a change and expects the stream to deliver it. A test-only override of the timeout was rejected: it adds a config knob and tests a value that does not ship. Cost: about 2 minutes, so the test sits in its own file.
- **Trace test extension.** `remote-trace.test.ts` gains `getItem` and `watchItems` expectations (span name `remote:<file>/<name>`, stream span ends with the stream). `getItem` and `watchItems` live in the dev-less build path, so the test calls them by hash for the real kinds the binary registers; if the binary registers no dialog kind, an unknown kind still exercises the span (`getItem` returns `null`).
- **Request count test is e2e on the dev server**, because the built binary has no fixture kind. The dev fixture source gets a related-row count per id (`fixture:<id>`, default stays 1 spec + 1 origin row) set through a dev-only command. The test counts `/_app/remote/` requests in the browser and `load` calls on the source (exposed by the fixture handles) for 1 and 20 related rows and asserts equality.
- **Shared schema** `projectIdSchema = v.pipe(v.string(), v.minLength(1))` in `features/shell/schemas/project-id.schema.ts`; behaviour of the 404 for a malformed id stays in the remote file.
- **Spec change is additive.** Two ADDED requirements; no existing requirement is modified.

## Risks / Trade-offs

- A new test finds a real deviation → fix it in this change with a test first, or list it with its reason here.
- 2-minute idle test slows CI → own file under `tests/web/live/`, runs with the other compiled-binary tests in the `unit` job (`bun test`); a separate CI job was not added to keep `ci.yml` unchanged.
- Request counts are timing-sensitive → count after the dialog is ready and the network is quiet, compare totals of the same scenario.

## Deviations

- **Idle test cannot change data on the binary.** The compiled binary registers no dialog kind and no attention source (`noAttention`), and no HTTP path publishes `request.opened` (only the dev-only fixture remote does). `tests/web/live/idle-stream.test.ts` therefore proves the connection half of the scenario: `waitingForYou` and `watchItems` stay open past `IDLE_TIMEOUT_SECONDS` plus a margin and keep receiving keep-alive comments (`: heartbeat` from `withStreamHeartbeat`, `: keep-alive` from Kit; Kit's reset the heartbeat timer, so a comment arrives every 15 s). Delivery of a change itself stays covered by the `live-value` and `attention.service` unit tests. Reason: no runtime knob or test-only publish route may be added. Revisit when a real dialog kind or attention source ships in the binary.
