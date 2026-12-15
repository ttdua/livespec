## 1. Shaping source content and tags (`packages/shapings`)

Blocked by: none

- [x] 1.1 Domain: `ShapingSource` gains optional `content` and `tags`; validation in `domain/validate-open.ts` (content non-empty, at most 20 000 characters; tags distinct `CAPABILITY_TAGS`), issues at `sources.<i>.content` and `sources.<i>.tags.<j>`, for `open` and `addSources` (spec `shaping` › Opening a Shaping, Adding sources)
- [x] 1.2 Store: migration `202612280000_shapings_source_content` (nullable `content`, `tags` JSON), schema, `store/rows.ts` mapping (old rows read back without them), repository and in-memory fake; repository contract suite covers restart
- [x] 1.3 Reads: `get` returns content and tags; `listShapings` returns tags and drops content; skip rule unchanged for same kind/ref/version (spec `shaping` › Shaping list read)

## 2. Shaping sessions in the pool (`packages/session-pool`)

Blocked by: none

- [x] 2.1 `src/server/shaping-sessions.ts`: `ShapingSessionSource` port and `createShapingSessions(deps)` with `ensure(shapingId, { retry? })` serialised per Shaping, live/pending check, next generation, open or `replace`, failure cap of 3 counted on the trailing run of `failed` sessions with `warmUntil` null (spec `session-pool` › Shaping session source, Ensuring a Shaping session, Shaping session failure cap)
- [x] 2.2 Context Input: enqueue `instruction` with key `shaping:<id>:context:<session id>` unless a queued or delivered context Input of the Shaping is already on the session (spec › Shaping session context)
- [x] 2.3 `close(shapingId)` on the same per-Shaping chain as `ensure`: stop every pending or live session of the Shaping, any role; log and continue on failure (spec › Closing a Shaping's sessions)
- [x] 2.4 Export from `src/server/index.ts`; tests in `src/server/shaping-sessions.test.ts` over the existing pool test support

## 3. Shaping session request, brief and context (`apps/web` composition)

Blocked by: 1, 2

- [x] 3.1 `apps/web/src/lib/server/composition/shaping-session-request.ts`: `shapingSessionSource(deps)` reading `ShapingsService.get` and `ProjectService.get`; answers only for `active` Shapings of a readable project; request per spec (main clone cwd, role `shaping`, no pack, no priority, task id) (spec `composition-root` › Shaping session request)
- [x] 3.2 Work `{ kind: "shaping", sourceTags }` from the union of latest-source tags, first-seen order, omitted when empty (spec › Shaping session work)
- [x] 3.3 Brief via `workBrief({ kind: "shaping", ... })` with source labels and related lines (spec › Shaping session brief)
- [x] 3.4 Context text: title, sources with label, version, content cut to 8 000 characters, related issues, pointer line; deterministic (spec › Shaping session context text)

## 4. Wiring and start step (`apps/web` composition)

Blocked by: 2, 3

- [ ] 4.1 Bind Shaping sessions in a new `wire-shaping-sessions.ts`: handlers start work without awaiting it; subscribe `shaping.activated`, `session.ended` (`exited`/`failed`, role `shaping`, subject Shaping), `shaping.approved`, `shaping.declined`; log failures by ids and error name; release on dispose (spec `composition-root` › Shaping sessions wiring)
- [ ] 4.2 `startShapingSessions(scope)` in `compose.ts` after `startSessions`: ensure with retry every active Shaping of every project (spec › Shaping sessions at start)
- [ ] 4.3 Composed-container tests (fixture app with scripted agent sessions): activation opens one session with the context Input and the brief at launch; queued activation; approve/decline closes; agent exit replaces with generation 2; restart opens no second; start opens a missing one; disposed container ignores events
- [ ] 4.4 Run `bun run check`
