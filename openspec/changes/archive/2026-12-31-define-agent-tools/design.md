## Context

`brainstorm.md` holds the agreed behaviour. This document says how it is built. Facts that shape it:

- `DurableDocs.writeDelta` opens its own transaction and knows nothing of phases. The store has one connection, so a guard and a write of two packages share a transaction only through `*InUnit` functions (`30-platform.md` section 7, R2 and R3).
- `ChangesToken` resolves `RequestsToken`, which resolves `ReferenceSearchToken`. The reference search must not resolve the changes service.
- The registry refuses loose argument schemas, and the key `then` of a scenario needs an approved lint exception at the one place that spells it (`packages/durable-docs/src/decode/decode.ts`).
- A chat Input holds the message text unchanged, without its id. Its key is `chat:<project>:<message>:<attempt>:<change>`; a discussion Input's key is `request:<id>:msg:<seq>`.
- `gatherExitFacts` runs every exit check, too much for a read that agents make on every turn.

## Goals / Non-Goals

**Goals:** thin tools; each rule in the package that owns it; no approval that outlives its content; one table for refusals and allowed actions.

**Non-Goals:** see `brainstorm.md`. Also: structured failure details and streamed calls (#457, #458).

## Decisions

### D1. Tools are stored per role
`ToolRegistry.get(role, name)` replaces `get(name)`. `register` refuses a name when a registered tool of that name shares a role. Rejected: one `ask_question` that branches on the role, whose schema would have to serve both.

### D2. One table per agent decides refusals and allowed actions
`packages/mcp/src/domain/change-tools.ts` holds a table of the main agent's tools (phase kinds, allowed while paused, needs an unapproved gate, needs a gate) and two pure functions over it: `changeToolRefusal` and `allowedChangeTools`. `domain/shaping-tools.ts` does the same for the Shaping agent. The state check and the status reader both call them, so they cannot disagree.

The table repeats a rule that `changes` owns (D3), because the root entry of `mcp` imports no workflow package. A parity test in `tests/repo` runs both over every state, as `shaping-state-parity.test.ts` does.

### D3. `changes` owns the authoring rule; writes check it in their transaction
`decideAuthoring(change, gateApproved)` in `packages/changes/src/domain/authoring.ts` says whether the document and the delta may be written.

- **Document:** `ChangesService.writeDocument` decides inside its unit. `BoundPorts` gains `gates`, a gate read bound to the unit.
- **Delta:** the adapter opens one app unit per call. It runs `checkAuthoringInUnit` once, then `writeDeltaInUnit` for each operation. A refused operation has written nothing, so later ones continue; a throw rolls the whole call back.

- **Leaving the phase:** a delta write does not move the change's version, so `nextPhase` could miss one made after it gathered its facts. `BoundPorts` also gains `deltas`, and the move reads the delta again in its unit.

An abandon or an approval is therefore either before the write, which is refused, or after it, when an abandon clears the lock. Rejected: checking only before the call (alternative B of `brainstorm.md`), and a phase rule inside `durable-docs`, which would then need to know phases.

### D4. The change document is its own row
Table `change_document`, one row per change, with its own version. It is not part of `change.state`, so a write does not move the change's version. A write that changes nothing keeps the version and adds no row, so it does not make an open gate stale.

### D5. A delta has a revision that never falls
Table `docs_delta_revisions(change_id, revision, updated_at)`. Every accepted write and every clearing raises it. The reference is `missing` while the delta has no operation, so "has a delta" means the same here and in `nextPhase`. The migration gives each existing delta revision 1. Rejected: a content hash, which is not ordered, while a reference version is a number.

### D6. Drafts are resolved from their source
`withDraftReferences` wraps the reference search. It resolves `document/change-document:<change>` and `document/spec-delta:<change>` directly from the changes repository and the durable docs, and passes everything else on. Request evidence, `read_item` and chips agree, and nothing is copied (R8). Search does not find drafts, as `durable-docs` requires. It reads the changes repository on the store, not the service, so no resolution cycle forms.

### D7. The Define gate's conditions are a rule of `changes`
`defineGateRefusal(change, facts)` is pure. The adapter gathers the facts, asks the requests service for the gate's state, then opens or revises. It revises as the calling session, so a replaced session is refused by the existing rule. An approval between these steps is caught by the requests package, which refuses a second Define gate for an approved iteration in the transaction that stores it. This holds for the Define gate only: a Ship gate may be asked again in one iteration.

The content part of the rule (delta, document, valid docs) is a function of its own, `defineGateContentRefusal`. An approval asks it again through the port `DefineGateConditions` of `requests`, because the agent may edit while the gate waits. The user's decision on 2026-12-30; the alternative, leaving it to #456, would let a broken spec be frozen until #457. A pause does not stop the user from approving, so the authoring part is not asked. Like the review findings, it is read before the answer's transaction; the moment in between is the case of #456. The adapter reads the changes repository and the durable docs, not the changes service, so no cycle forms.

Only `DurableDocs.validate` is asked, not `conflicts`: the app fixes `specConcurrency` to `lock`, in which no conflict can arise. When `detect` becomes selectable, the gate has to ask for conflicts too.

### D8. The recipient of a discussion may reply
`recipientOf` in `requests/src/server/input-effect.ts` already finds who receives a request's Inputs. It moves to its own module and `reply` uses it. Another subject's request is refused by the same comparison. `revise` keeps the asker rule.

### D9. User messages are known by their key
`acknowledgeNext` takes optional key prefixes; the main agent's tool passes the prefixes of chat and request Inputs, exported by the packages that build those keys. The answer holds the chat message id, parsed next to the function that builds the key, because the agent has no other way to name the message it hands back. `handBack` takes the change it comes from and compares it under the message lock, so a redirect in between cannot hand back a message of another change.

### D10. Scenario fields are reused, not respelled
`@livespec/durable-docs/content` is a new storage-free entry. It builds strict schemas from the entries of the schemas in `decode.ts`, so `then` is spelled once and the approved exception stays where it is.

### D11. Status is assembled per subject
`change-status.ts` and `shaping-status.ts` read the services and ask the tables of D2. The allowed actions follow the caller's role, so a scout bound to a change or Shaping gets those of its survey. `ChangesService` gains `row(id)`, the listed row of one change, and `phaseGate(id)`, the kind of the current gate and whether it is required, computed from three facts only. For a request that awaits a revision, the notes come from its last closed round.

### D12. An open gate hears of draft edits
The request dialog watches a fixed list of events. `doc.delta-changed` and `change.step-recorded` join it; the adapter of D3 publishes the events of its unit after commit, as every service does.

### D13. Where the app code goes
`composition/change-agent/` has one file per responsibility: `states`, `delta`, `gate`, `question`, `messages`, `draft-references`, `change-status`, `shaping-status`, `open-requests` and `role-actions` (shared by the two statuses), and an `index` that binds the ports. `composition/define-gate-content.ts` lies outside it, because the user's approval reads the same facts.

## Risks / Trade-offs

- [An approved spec cannot be corrected until #457 brings `return_to_phase`] → agreed with the owner; the user uses Request changes instead of an approval with notes.
- [The user's answer compares versions before its transaction, so an edit in that moment is missed] → a case of #456, whose rule it breaks; not changed here.
- [After Request changes the agent empties the delta, so the gate waits for a revision that is refused with `no-spec-delta`] → the agent can add an operation again; withdrawing such a gate belongs to leaving the phase (#457).
- [A question or gate opened while the change is being abandoned can stay open] → the durable withdrawal of a closed change's requests is #463.
- [A malformed operation refuses the whole `edit_spec_delta` call] → the result names its path; nothing was written, so the agent sends the call again.
- [The discussion Input's text changes] → the user's words stay its first line, which the session dialog shows; the thread keeps the user's text alone.
- [A message sent before Start is part of the context and has no Input] → it cannot be acknowledged or handed back.

## Migration Plan

`202701100001_changes_document` and `202701100000_docs_delta_revisions`, both additive. An older binary does not know the timeline rows `document-written` and `progress` and fails to decode them, so going back needs the database backup from before the update.

## Open Questions

None.
