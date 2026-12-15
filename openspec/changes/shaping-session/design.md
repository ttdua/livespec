## Context

`brainstorm.md` holds the intent, the alternatives and the agreed approach. Relevant code today:

- `packages/session-pool/src/server/main-sessions.ts`: `poolMainSessions(pool, requestFor)`, the pool as the changes package's `MainSessions`; the composition root builds the request (`apps/web/src/lib/server/composition/main-session-request.ts`).
- `pool.open` is idempotent per `(subject, role, generation)` (unique key in `sessions`); `pool.replace(s, generation)` reopens a successor that keeps the work brief, moves unread Inputs, enqueues a handoff and stops `s`; recovery fails a `starting` session and reopens generation + 1.
- `session.ended` carries `sessionId` and reason `closed`, `exited` or `failed`. A session that finished a turn has `warmUntil` set (`updates.ts`, turn end), never cleared.
- `shaping.activated`, `shaping.approved` and `shaping.declined` are published after commit; `activateQueued` runs at start before the sessions start step (`compose.ts`).
- `ShapingSource` rows (`shaping_source`) hold kind, ref, version and an issue title.

## Goals / Non-Goals

**Goals:** one Shaping session per Shaping and generation, opened on activation and at start; replace on failure with a cap; close on approve or decline with scouts; source content and tags stored and used for the brief, the work profile and the first Input.

**Non-Goals:** filling content and tags from the orchestrator (#215), a production `ProjectForge` (#214), Shaping agent tools and prompts, UI.

## Decisions

**D1. Session policy in the pool package, Shaping knowledge in the app.** `createShapingSessions(deps)` in `@livespec/session-pool/server` (beside `poolMainSessions`) owns generations, the failure cap and closing, because only the pool reads session rows. It knows Shapings only through a port `ShapingSessionSource.read(shapingId, generation)` that answers `{ request, context }` (an `OpenSessionRequest` and the first Input text) or `undefined` when the Shaping is not active or its project cannot be read. The composition root implements the port from `ShapingsService.get` and `ProjectService.get` and subscribes to events. Rejected: the pool subscribing to `shaping.*` (it would read Shapings), a coordinator in the app reading session rows (duplicates the pool's rules outside it).

**D2. `ensure(shapingId, { retry? })`** runs serialised per Shaping (one promise chain per id) and:
1. lists the subject's sessions with role `shaping` (`repo.listBySubject`);
2. when one is live or pending (`pending`, `starting`, `idle`, `running`), skips to step 6 for it (a successor reopened by recovery gets its context too);
3. counts trailing failures: sessions in state `failed` with `warmUntil` null, newest generation first, stopping at the first other one; at three or more without `retry`, logs `error` ("shaping session failure cap reached", shapingId, count) and stops;
4. reads the source for generation `max + 1` (1 when none); `undefined` → stops;
5. with no earlier Shaping session: `pool.open(request)`; otherwise `pool.replace(latest, generation)`, so unread Inputs move and the brief is kept (as for main sessions);
6. enqueues the context as an `instruction` with key `shaping:<shapingId>:context:<sessionId>`, unless the session already holds a `queued` or `delivered` Input whose key starts with `shaping:<shapingId>:context:` (one moved from a predecessor that never read it). Each session thus gets the context once, and a repeated `ensure` adds nothing (the key is idempotent).
Concurrent paths converge: the unique key makes a recovery reopen and an `ensure` of the same generation the same row.

**D3. Triggers.** Every handler starts its work without awaiting it (`void run().catch(log)`): `session.ended` is published inside the ended session's serial chain and the bus awaits each handler, so awaiting `ensure` (whose `replace` stops that session on the same chain) would deadlock; Shaping commands also keep their latency free of the pool. `ensure` and `close` share one chain per Shaping, so a `close` queued after an in-flight `ensure` stops the session it opened. `shaping.activated` → `ensure(id)`. `session.ended` with reason `exited` or `failed` → find the session; when its subject is a Shaping and its role `shaping`, `ensure(subject id)`. `shaping.approved` / `shaping.declined` → `close(id)`: every session of the subject in a live or pending state (role `shaping` and `scout`) is stopped; a failure is logged per session and does not stop the others. Start step `startShapingSessions(scope)`, after `startSessions`: for each project, each Shaping with stage `active` → `ensure(id, { retry: true })`. Activations published before the subscription (the start `activateQueued`) are covered by this pass. Handler failures are logged by id and error name, never thrown into the bus. The start pass catches per project (listing) and per Shaping, so one failure does not stop the others.

**D4. Failure cap = 3, restart is one more try.** "Without a finished turn" is `warmUntil` null: an agent that never answers counts, one that worked and later crashed resets the count. `retry: true` (start pass only) skips step 3 once; a failure after it raises the count to four and stops again. A restart during `starting` (recovery fails and reopens) also adds a failure without a turn; the start retry covers it, accepted.

**D5. The request** (composition root): `projectId`; `subject { kind: "shaping", id }`; `role "shaping"`; `cwd` = `project.clonePath` (the main clone; read-only by role: excluded `edit`/`write`, permission policy `role-read-only`); `work { kind: "shaping", sourceTags }` with the union of the sources' tags in first-seen order, omitted when empty; `generation`; `taskId "shaping:<id>"`; no pack, no priority (a Shaping counts as `normal`); `brief = workBrief({ kind: "shaping", title, sources, related })` where each source is `{ title, body }`: issue `#<n> <title>`, message `message <id>`, reference `<ref>`, body = content or `""`; related = `#<n> <title> (<state>): <reason>`. Sources are the latest version of each (`get`).

**D6. The context text** (first Input): `# Shaping: <title>`, then `## Sources` with one block per source (label as in D5, version, and its content cut to 8 000 characters with `…`), then `## Related issues` when any, then one line pointing the agent to `read_forge` and `read_item` for more. Plain markdown, deterministic. Cut per source only; a Shaping's sources are few.

**D7. Source content and tags in `shapings`.** `ShapingSource` gains optional `content` (non-empty, at most 20 000 characters, refused beyond with an issue at `sources.<i>.content`: the caller cuts, as a trust boundary refuses rather than silently changes) and `tags` (a list of distinct `CAPABILITY_TAGS`, at most 14; unknown or repeated tags refused at `sources.<i>.tags.<j>`). Identity and the "same kind, ref and version is skipped" rule are unchanged: a repeat with other content is skipped. `get` returns them; `listShapings` returns tags and drops content (the board does not need it). Migration `202612280000_shapings_source_content` adds nullable `content text` and `tags text` (JSON array) to `shaping_source`; older rows read back without them.

**D8. Public surface.** New exports: `createShapingSessions`, `ShapingSessions`, `ShapingSessionSource` from `@livespec/session-pool/server`; `ShapingSource` gains two optional fields. No existing signature changes. Shapes in plan.md › Contracts.

## Risks / Trade-offs

- [Event handler races with recovery at start] → serialised `ensure` per Shaping plus the store's unique key; the start pass treats `starting` as live, and recovery's reopen of generation + 1 is the same row `ensure` would open.
- [Replacement keeps the first brief] → as specified for main sessions; a session that read its context gets a fresh one on replacement, so the agent sees new sources.
- [An unread context moves to the successor] → the successor then holds the older context instead of a fresh one (no duplicate); accepted: it was never read, and later sources reach the agent as their own Inputs once routing adds them (#215).
- [Context Input comes after moved Inputs] → the handoff instruction already names the previous session; acceptable, documented.
- [Main clone missing or not cloned] → the launch fails, counts toward the cap, and logs; no special path.
- [Sources without content until #215] → the brief holds titles only; the session still opens.
- [A Shaping session closed by hand while the Shaping is active (`session.ended` reason `closed`)] → not replaced; the Shaping gets a session again at the next start. Accepted: a deliberate close is not a failure.
- [Large content in the store] → bounded at 20 000 characters per source version.

## Migration Plan

One additive `shapings` migration; no backfill. Rollback: the columns are ignored by older code. Active Shapings without a session get one at the first start after deploy.

## Open Questions

None.
