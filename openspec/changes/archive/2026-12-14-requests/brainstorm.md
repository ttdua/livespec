## Design Summary

**Intent.** A Request is the one thing the application asks the user: every
review dialog (Shaping review, Define / Plan / Ship gates, Question, Stuck,
Amendment, New dependency, Scope decision) is backed by one Request aggregate.
It guarantees that the user is never asked without context, never answers
outdated content, never approves work with open review findings, and that only
the user answers. Source: issue #23, `01-workflow.md` §8 (Requests),
`10-user-and-web-ui.md` (Review screens: shared rules; §1 Required context;
§2 Common screen structure), `30-platform.md` §1b. Scope, out of scope,
decisions and acceptance criteria are settled by the issue; it lists no open
questions. This document confirms the design and records the calls left to the
builder.

**Who builds on it.** `units-and-evidence` #24 (amendments, stuck, plan gate),
`ui-review-shaping-define` #53, `ui-review-plan-build` #54, `ui-review-ship`
#55, `notifications` #60, and later the MCP request tools of
`mcp-tools-change`.

### Living specs this change touches

- `domain-contracts`: *Shared value types* already lists `REQUEST_KINDS` (the
  nine kinds); *Branded identifiers* has the `request` id; *Domain event
  catalog* has `request.opened` (`requestId`, `kind`, optional `changeId`,
  `shapingId`) and `request.answered` (`requestId`, `optionId`). **This change
  alters the catalog** (see Key Decisions 6).
- `change-lifecycle`: *Gates on phase exit* reads approvals and escalation from
  `GateStatus`; *Change iterations cap* raises and reads Stuck requests through
  `StuckRequests`; *Status reasons* reads `open-request` from a
  `StatusSignalSource`. Requests provides the real adapters of these three
  ports; their requirements are not changed.
- `composition-root`: today binds a gate status that approves nothing, no
  status signal source and an in-memory Stuck sink. **This change alters that
  requirement**: the Requests service and its three adapters are bound instead.
- `references-search`: `request` (`rq`) is a reference kind; *Item sources*
  says the owning module provides its source; *Reference resolution* gives
  `resolveMany` with status `current` / `changed` / `missing`. Requests uses
  resolution for evidence and provides the `request` item source.
- `ui-shell-dialogs`: *Draft answers persist* already stores drafts per item
  kind and id, removed when the kind clears it. Requests reuses it.
- `inputs`: *Enqueue an Input* (idempotent by key) carries Request changes and
  discussion messages to the asking session.

### The Request

```text
Request
  id, projectId, kind (one of REQUEST_KINDS)
  subject: change? | shaping?, unit?        (what it is about)
  origin:  phase id + kind, iteration, unit?, attempt?, session   (set by the application)
  asker:   the session that asked (receives Inputs)
  ask           one line: what the user must decide
  whyNow        what is blocked, what the agent does meanwhile
  evidence[]    references { kind, id, version }, at least one, each resolvable
  options[]     { id, label, consequence, recommended? }   at most one recommended
  ifNotAnswered { blocking, onLater }
  briefing[]    claims { text, evidence refs[] }            advisory
  rounds[]      round n: content, answer?                   history
  thread[]      discussion messages (user / agent)          never an answer
  state: open | answered | withdrawn
  version       content revision
```

### Lifecycle

```text
open(round 1) --user answers option--> answered  -> event moves the workflow
     |
     +-- user: Request changes (notes) --> Input to asker; round closed
     |        asker revises --> round n+1 open (same request id)
     +-- asker revises content (no answer) --> version+1, open answers go stale
     +-- withdrawn by the application (e.g. the change was abandoned)
```

- **Open**: refused (`incomplete-request`, listing every missing field) unless
  ask, why now, at least one evidence reference that resolves, options each
  with a consequence, and if-not-answered are present. A reference that does
  not resolve (`missing`) is refused by name. Gate kinds get their options from
  the application (Approve, Request changes); other kinds take the agent's.
- **Briefing**: a claim with no evidence, or whose evidence does not resolve,
  is shown as **unsupported** on read; it does not refuse the request.
- **Answer**: only the user's click; carries the content version the user saw.
  Refused `stale` when the version differs; refused `already-answered` on a
  closed round; refused `unknown-option`. The recommended option is marked and
  never preselected (no default answer exists in the model). "Answer later" is
  not an answer: nothing is recorded, the draft stays.
- **Request changes**: closes the round with the user's notes (and inline
  comments), delivers them as one Input to the asking session, keeps the
  request open for the next round. Earlier rounds stay readable.
- **Discuss**: a message from the user is an Input to the asking session; the
  agent's reply is appended to the thread. Discussion never changes the
  request's state or answers it.
- **Gate with review findings**: opening a Define or Plan gate request is
  refused (`open-findings`, listing them) while any finding of a spec review
  (Define) or plan review (Plan) of that phase iteration is open. A phase in
  which the pack ran no such review has no findings and is not blocked. Reading
  the gate shows every finding of that review with its disposition. An approval
  is also refused if a finding opened after the request was raised.

### Reads for the UI (`30-platform.md` §1b)

- `listWaiting(projectId)`: every open request of the project with the row
  fields (kind, subject, ask, why now, blocking, opened at), one call.
- `listByItem(ref)`: every request about a change, Shaping or unit, open and
  closed, one call.
- `get(id)`: the request with its evidence resolutions, briefing claims marked
  supported / unsupported, rounds, thread, and for gates the findings with
  dispositions, in one read (one `resolveMany`, one findings read).

### Goals, non-goals, anti-goals

- **Goals**: the four acceptance criteria of #23; real adapters for
  `GateStatus`, `StuckRequests` and the `open-request` status signal; events
  that move the workflow.
- **Non-goals** (owned elsewhere): the dialogs and their main panels (#53–#55),
  notifications (#60), finding dispositions (`review-findings` #25), units and
  amendments content (#24), the MCP tools that open requests
  (`mcp-tools-change`), the scope-rule table (`change-lifecycle`).
- **Anti-goals**: any path where an agent or tool output answers; a
  preselected recommendation; an answer applied to content the user did not
  see; a gate approved with an open finding; per-row reads in the lists.

## Alternatives Considered

### Alternative A: Requests inside `@livespec/changes`
- **Approach**: add the Request as a child entity of the Change aggregate.
- **Pros**: one package, gate status read in the same repository.
- **Cons**: Shaping reviews and orchestrator scope decisions have no change;
  the Change aggregate grows a second consistency boundary; every request
  write would lock the change's version.
- **Why not chosen**: a Request has its own invariants and lifecycle; coupling
  them breaks the aggregate boundary `change-lifecycle` set with ports.

### Alternative B: Requests as generic dialog items in the web app
- **Approach**: keep requests in `apps/web` next to dialog drafts.
- **Pros**: close to the UI that renders them.
- **Cons**: business rules (refusals, staleness, gate findings) in the app
  layer; `change-lifecycle` and `units-and-evidence` could not depend on it.
- **Why not chosen**: violates the domain / infrastructure split.

### Alternative C: A new request per round
- **Approach**: Request changes closes the request; the revision is a new
  request linked by `previousId`.
- **Pros**: each request is immutable once answered.
- **Cons**: history, references and "the user sees only the next request" need
  chain walking; `GateStatus` would search chains.
- **Why not chosen**: rounds on one request give history and a stable id for
  free.

## Agreed Approach

A new package `@livespec/requests` (pure domain, server service, SQLite store,
fakes and contract testing entry), the same shape as `@livespec/changes`, with
rounds on one request id (rejects Alternatives A, B and C for the reasons
above). Other changes' data is read through ports with in-memory fakes;
composition binds the real adapters that exist today and fakes-equivalent
defaults for the rest.

## Key Decisions

1. **Package**: `@livespec/requests` (my call, following `@livespec/changes`).
2. **Content version = request revision + the current versions of its evidence
   items** (my call). Staleness compares the version the user saw with this
   value on submit, so a changed document or a new commit makes the answer
   stale without the agent revising the request. The read returns it; the live
   "Content changed" banner of the dialogs uses it.
3. **Only the user answers** (my call on enforcement): the answer commands are
   exported from a separate `./user` entry; the MCP tool layer, session pool
   and agent-facing code must not import it, checked by a repository invariant
   test; the service records the actor `user` on every answer.
4. **Request changes is a round outcome, not an option** (my call): gates and
   every kind accept it; its notes become one Input (idempotent key per
   request and round).
5. **Findings come from a port** `ReviewFindings` owned by `review-findings`
   #25 (my call): `ofPhase(changeId, phaseId, iteration)` returns the findings
   of the spec or plan review that ran with their dispositions and an open
   flag; nothing ran → empty. In-memory fake in this package; composition
   default reports no findings until #25 binds its adapter.
6. **Event catalog** (alters `domain-contracts`): add `request.revised`
   (`requestId`, `round`, `version`) for content revisions and new rounds,
   `request.changes-requested` (`requestId`, `round`) and `request.withdrawn`
   (`requestId`). `request.answered` keeps `requestId` and `optionId`.
7. **Real adapters of `change-lifecycle` ports** (alters `composition-root`):
   `GateStatus.approved` is true when the gate request of that change, phase
   and iteration is answered Approve; `GateStatus.escalated` is true when a
   gate request was opened for that iteration of an escalating phase;
   `StuckRequests` opens and reads a Stuck request (one per change and
   iteration count); a `StatusSignalSource` reports `open-request` per change
   with an open blocking request.
8. **Drafts reuse the dialog drafts** of `ui-shell-dialogs` through a small
   port: a successful answer clears the draft of `request/<id>`; a refused
   answer (stale, findings) keeps it.
9. **Requests are referenceable**: the package provides the `request` item
   source for the reference index (title = the ask, open flag = state open).
10. **"Write my own answer"** is allowed for Question only (my call); its text
    is stored with the answer under the reserved option id `own`.
11. **Withdraw** is application-only (an abandoned change withdraws its open
    requests through the `change.abandoned` event); it is not an answer.

## Open Questions

None. The issue lists none; the calls marked "my call" above are open to
correction at this gate.
