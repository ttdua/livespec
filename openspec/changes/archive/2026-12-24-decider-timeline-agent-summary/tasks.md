## 1. Turn events in the contract

Blocked by: none

- [x] 1.1 `packages/contracts/src/ports/decider/port.ts`: `TurnState`, the `turn` member of `TimelineEvent` and `TIMELINE_MAX_TURNS` (design D1)

## 2. Turn records in the session store

Blocked by: none

- [x] 2.1 `domain/turn-record.ts`, the `session_turns` migration and the turn methods of `SessionRepository`, SQLite and in-memory (design D2)

## 3. Turns are recorded and sent

Blocked by: 1, 2

- [x] 3.1 `domain/turn.ts` and `server/turn-log.ts`: record before the step boundary, best effort (design D3, D4)
- [x] 3.2 Leftover running turns become `interrupted` at recovery (design D5)
- [x] 3.3 `server/effort-context.ts`: send at most the latest 5 turns; a failed read leaves them out

## 4. Remove the excerpt of the agent's text

Blocked by: 3

- [x] 4.1 Take out rubric version 6, the `pi-acp` markers, the warning decoding, the text filter and the secrets wiring; these paths equal the branch base again
- [x] 4.2 Take the report out of the contract, the turn fold, the record, the table and the effort request; export `TurnRecord`
- [x] 4.3 Tests cover the counts-only specs, with `tests/web/composition/milestones.test.ts`: repeated tool failures show in the decider request, and no text of the turn does (issue #228 acceptance)

## 5. End-to-end check through the wired app

Blocked by: 4

- [x] 5.1 Prove that the composition test fails when no turn is sent
- [x] 5.2 Run `task check` and fix every failure
