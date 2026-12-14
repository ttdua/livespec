## Why

Every review dialog (gates, questions, stuck reports, amendments, new dependencies, scope decisions, Shaping reviews) needs one model behind it that guarantees the user is never asked without context, never answers outdated content, never approves work with open review findings, and that only the user answers. Today `change-lifecycle` reads gates and Stuck requests through stubs that approve nothing, so no change can pass a human gate. The UI review changes (#53–#55), notifications (#60) and units (#24) are blocked on this aggregate.

## What Changes

- New package `@livespec/requests`: the Request aggregate for the nine request kinds, with required context (ask, why now, origin, at least one resolvable evidence reference, options with consequences, if not answered), briefing claims linked to evidence (unsupported claims flagged), rounds, a discussion thread, staleness by content version, and answers that only the user can give.
- Request changes closes the round and becomes an Input to the asking session; discussion messages are Inputs too; answers publish events that move the workflow.
- Define and Plan gate requests are refused while a finding of that phase's spec or plan review is open; a gate read shows every finding with its disposition.
- UI reads: `listWaiting(projectId)`, `listByItem(subject)` and `get(id)` in one call each.
- Real adapters for the `change-lifecycle` ports `GateStatus`, `StuckRequests` and an `open-request` `StatusSignalSource`; the request item source for the reference index.

**Domain event catalog**
- From: 38 event types; `request.opened` and `request.answered` only.
- To: 41 types, adding `request.revised`, `request.changes-requested` and `request.withdrawn`.
- Reason: rounds, revisions and withdrawals must reach live UI queries, notifications and the reference index.
- Impact: non-breaking addition; exhaustive switches over `DomainEvent["type"]` must handle the new types.

**Composition root**
- From: a gate status that approves nothing, no status signal source, an in-memory Stuck request sink.
- To: the requests service on the app store, its migrations, and its gate status, Stuck requests, status signal and reference item source bound into the changes service and the references projector.
- Reason: lets changes pass human gates and show `waiting-for-you`.
- Impact: non-breaking for callers; adapters passed to the wiring still override the defaults.

## Capabilities

### New Capabilities
- `requests`: the Request aggregate, its required context, answers, rounds, discussion, staleness, gate findings rule, reads, events and the adapters it provides to `change-lifecycle` and `references-search`.

### Modified Capabilities
- `domain-contracts`: the domain event catalog gains three request event types.
- `composition-root`: the composition root builds the requests service and binds its adapters instead of the stubs.

## Impact

- New: `packages/requests` (domain, server, store, fakes, testing entries), repository tests `tests/repo/requests-entries.test.ts` and `tests/repo/requests-guard.test.ts`.
- `packages/contracts/src/events/catalog.ts` (three event types).
- `apps/web/src/lib/server/composition/` (`compose.ts`, `wire.ts`, `tokens.ts`, `changes-adapters.ts`): migrations, bindings, removal of the stub gate status and in-memory Stuck sink.
- Dependencies: workspace packages only (`@livespec/contracts`, `@livespec/store`, `kysely`, `valibot`); no new third-party dependency.
- Out of scope: dialogs and screens (#53–#55), notifications (#60), finding dispositions (#25), unit content (#24), the MCP tools that open requests (`mcp-tools-change`), the scope-rule table.
