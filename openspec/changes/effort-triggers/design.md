## Context

The agreed behaviour is in `brainstorm.md`. Today:

- `session-pool` records an optional `Milestone` (`phase | gate | answer`, id) with an Input at enqueue (`server/enqueue.ts`, table `session_milestones`), holds the milestone Input until no turn runs (`server/delivery.ts` `holdAt`), then `applyMilestone` (`server/milestones.ts`) asks `deciders.decideEffort` on the session's serial chain with `context: ""` and sends the level through `port.setEffort`.
- `decider-system-one` gates the call in `decideRedecision` (`domain/redecision.ts`), dedupes on `(sessionId, milestoneId)` through a unique index and an in-flight map (`server/effort-decision.ts`), records `milestoneId` and `milestoneKind` on the effort record, and builds the request context from the target mix and risk signals only (`server/requests.ts`, `domain/context.ts`, `domain/wire.ts`).
- `decider-tuning` code reads `milestoneKind === "phase"` for segments (`domain/tuning/samples.ts`) and counts effort decisions with a milestone for flip-flops (`domain/tuning/margin.ts`).
- The pool sees step progress through `SessionUpdate` (`tool-call` with `started | completed | failed`, `turn-ended`); pi-acp applies a `thinkingLevel` change from pi's next LLM request without interrupting the current one.
- No production producer passes a milestone yet; only tests do.

## Goals / Non-Goals

**Goals:**
- One vocabulary, *effort trigger*, covering the three milestone kinds and the four new kinds, in both packages.
- New triggers batched per step and decided once at the step boundary, off the delivery path.
- The decider receives the batched triggers' kinds and text.
- Records keep every trigger kind and id; dedupe per trigger id survives restarts.

**Non-Goals:**
- Wiring producers (chat routing, CI, review, orchestrator) to pass a trigger kind.
- Any change to `@livespec/contracts`, to the effort delivery adapter, or to the tuning rules.
- The work brief of #171.

## Decisions

1. **Trigger kinds as one closed union in `decider-system-one`.** `EFFORT_TRIGGER_KINDS = ["phase","gate","answer","chat","instruction","ci-failed","review-comment"]`, with `MILESTONE_KINDS` the first three. `session-pool` imports the type from `@livespec/decider-system-one` (it already imports `DecisionContext` from there), so there is one source. Alternative, a union per package: two lists drift.
2. **A trigger carries `{ kind, id, text }`.** The pool fills `text` from the Input. The id is producer-supplied and unique within a session (the milestone id rule today).
3. **Step boundary = a `tool-call` update with status `completed` or `failed`, or `turn-ended`.** These are the points where the agent is about to make its next LLM request, the moment a new level can still apply. A `message` update is not a boundary (it streams inside one LLM request).
4. **Batch decision runs off the session's serial chain.** At a boundary (handled on the chain, after `onTurnEnded` for a turn end) the pool takes the session's undecided non-milestone triggers and starts the decider call without awaiting it on the chain. `LiveSession.effortBatch` holds a claim `{ decision: Promise<Outcome>, applied: boolean }` where the promise covers **only the decider call**. When it settles, a continuation re-enters `core.serial.run(s, …)` and applies the result (send, store, activity, trigger outcomes) unless `applied` is already true, then clears the claim. One claim per session; triggers arriving meanwhile wait for the next boundary. Alternative, awaiting on the chain as milestones do: a decider timeout would stall delivery of later Inputs.
5. **Milestones keep their hold and absorb pending triggers.** When a held milestone is decided (on the chain), a running claim is awaited through its decision promise only (never through the chain, so no deadlock), applied by the milestone path itself, and marked `applied`; then the milestone is decided together with the session's remaining undecided non-milestone triggers. A session never has two effort decisions running.
5a. **Trigger text.** `StoredTrigger` keeps no text; the pool reads each trigger's Input through `deps.queue.get(inputId)` when it builds the request. An Input that is gone gives an empty text; the trigger is still decided and recorded.
5b. **Fix-loop round 5** is decided by the fix-loop caller (#43) through `decideEffort` with `fixRound: 5`, not through pool triggers; the pool's "subagent triggers are settled as kept" does not affect it. An undecided milestone after a restart keeps today's behaviour (held, decided, then delivered).
6. **Dedupe per trigger id in the decider store.** A new table `decider_decision_triggers (decision_id, session_id, trigger_id, kind, position)` with a unique index on `(session_id, trigger_id)`; the record and its trigger rows are written in one transaction. A batch whose ids are all decided returns the latest recorded decision of those ids with no call; a batch with some decided ids drops them and decides the rest. The in-flight map keys on the session alone (one effort decision per session at a time; a second request waits for the first, then re-filters its ids), or on the sorted ids when there is no session. This removes the partial-overlap race (`{a,b}` and `{b,c}`). A residual `decision-exists` conflict re-filters and asks for the ids left, or returns the latest record when none is left. Alternative, a JSON column: no uniqueness guarantee across rows.
7. **Migration of the `deciders` store.** `202612240000_deciders_decision_triggers`: create the table, copy every row with a `milestone_id` (kind from `milestone_kind`; rows written before `milestone_kind` existed have it NULL and are copied as `gate`, which tuning treats as non-phase exactly as it treated the NULL kind), drop the `decider_decisions_milestone` index and the `milestone_id` and `milestone_kind` columns. `DecisionRecord.milestoneId`/`milestoneKind` become `triggers: readonly { kind; id }[]` (absent on non-effort records).
8. **Migration of the `sessions` store.** `202612240000_sessions_effort_triggers`: rename `session_milestones` to `session_effort_triggers`, rename `milestone_id` to `trigger_id`; kinds widen to the union. `Milestone` becomes `EffortTrigger`; `saveMilestone`, `decideMilestone`, `milestoneOf`, `pendingMilestone` become the trigger equivalents plus `undecidedTriggers(sessionId)` (non-milestone, outcome null, enqueue order). The optional `enqueue(s, input, trigger?)` keeps its position.
9. **Context carries the triggers, bounded.** `encodeDeciderContext` gains `triggers: { kind, text }[]`; the effort wire state sends `triggers`. Each text is cut to `TRIGGER_TEXT_MAX_CHARS = 2000`, and at most `BATCH_CONTEXT_MAX_TRIGGERS = 20` are sent (the latest), while every id is recorded. Decoding stays total: a malformed `triggers` gives none. Session requests send no triggers.
10. **Policy input.** `RedecisionInput.milestone?` becomes `triggers: readonly EffortTrigger[]`; `decideRedecision` keeps the order fix round → subagent → flagged → empty batch (`keep`, reason "no trigger") → `ask`.
11. **Tuning reads triggers.** Segments start at a trigger of kind `phase`; flip-flop, raised-share and cooldown counts use effort decisions with at least one trigger. Every effort record written by this change has triggers (a policy `keep` writes no record), so the counts match today's on today's data.
12. **Compiling commits.** The record and policy shapes change in the task that also updates their callers: the record shape with the store (and the mechanical caller updates in `effort-record.ts`, `effort-decision.ts`, `samples.ts`), the policy input with the batch service (and the one-line caller in `session-pool/server/milestones.ts`), the pool repository rename with its call sites. Each task ends with `bun run typecheck` green.

## Risks / Trade-offs

- [The first step after a trigger runs at the old level, and with decider latency the level often applies one step later] → accepted by the owner for full-context batching.
- [Chatty producers send many triggers] → one decision per step at most per session; `lowerMargin` and flip-flop tuning damp level changes.
- [Trigger text sent to a remote decider] → it is the same text the agent already receives; the transport rules (HTTPS or loopback, no logging of the body) stay.
- [In-flight batch lost on crash] → the triggers stay undecided in the store and are decided at the next boundary after resume.
- [Dropping two columns of `decider_decisions`] → data is copied first in the same migration; covered by a migration test on a seeded store.

## Migration Plan

Both migrations run forward on startup through the existing module migration sets. Rollback is a restore of the database backup; no down migration exists in this repo.

## Open Questions

- None. Follow-up after #171: add the work brief to the effort request.
