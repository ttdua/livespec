## 1. Turn events in the contract and the timeline

Blocked by: none

- [x] 1.1 `packages/contracts/src/ports/decider/port.ts`: `TurnState`, the `turn` member of `TimelineEvent`, `TIMELINE_MAX_TURNS` and `TIMELINE_REPORT_MAX_CHARS` (design D1)
- [x] 1.2 `packages/decider-system-one/src/domain/timeline.ts`: cut a `turn` text and mark the timeline; the entry receives `turn` events

## 2. Rubric version 6

Blocked by: none

- [x] 2.1 `packages/decider-system-one/src/domain/rubric.ts`: the effort focus and the risk limits explain `turn` events; `RUBRIC_VERSION = 6` (design D10)
- [x] 2.2 `packages/decider-system-one/tests/domain/rubric.test.ts`: verbatim copy of version 5, fingerprints 1 to 5 unchanged, version 6 pinned

## 3. Turn records in the session store

Blocked by: none

- [x] 3.1 `packages/session-pool/src/domain/turn-record.ts` and the `session_turns` migration (design D2)
- [x] 3.2 Turn methods of `SessionRepository`, SQLite and in-memory, under the shared contract suite

## 4. Agent report filter

Blocked by: 3

- [x] 4.1 `packages/telemetry/src/scrub.ts`: export the string scrubbing as `scrubText`
- [x] 4.2 `packages/session-pool/src/domain/fences.ts`: remove fenced blocks and tell when one is left open (design D5)
- [x] 4.3 `packages/session-pool/src/domain/agent-report.ts`: mask, remove, collapse and cut in the specified order (design D5)
- [x] 4.4 `packages/session-pool/src/domain/session-secrets.ts`: the secret values of a session's MCP servers (design D6)

## 5. pi-acp marks its own notices

Blocked by: none

- [x] 5.1 `crates/pi-acp`: crash, lost-context and dialog notices carry `_meta.piAcp.warning` through one helper; README updated (design D7)

## 6. Marked chunks become warnings

Blocked by: none

- [x] 6.1 `packages/session-pool/src/acp`: decode a chunk with a text `_meta.piAcp.warning` as a warning update (design D7)

## 7. Turns are recorded

Blocked by: 3, 4, 6

- [ ] 7.1 `packages/session-pool/src/domain/turn.ts`: how an update changes a turn (design D4, D8)
- [ ] 7.2 `packages/session-pool/src/server/turn-log.ts`: record before the step boundary, best effort, with the session's and the application's secrets (design D3, D6)
- [ ] 7.3 Leftover running turns become `interrupted` at recovery (design D9)
- [ ] 7.4 `apps/web` composition passes `knownSecrets` to the pool

## 8. Turns reach the effort request

Blocked by: 1, 7

- [ ] 8.1 `packages/session-pool/src/server/effort-context.ts`: send at most the latest 5 turns; a failed read leaves them out
- [ ] 8.2 Pool tests for privacy, restart and the boundary that asks

## 9. End-to-end check through the wired app

Blocked by: 2, 5, 8

- [ ] 9.1 `tests/web/composition/milestones.test.ts`: repeated tool failures show in the decider request, and no tool data, fenced code or known secret does (issue #228 acceptance)
- [ ] 9.2 Run `task check` and fix every failure
