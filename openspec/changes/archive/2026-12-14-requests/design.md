## Context

`brainstorm.md` holds the agreed behaviour; this file records how it is built.
Current state found in the repository:

- `@livespec/changes` (#21) reads gates through `GateStatus`, Stuck requests
  through `StuckRequests` and status signals through `StatusSignalSource`
  (`packages/changes/src/server/ports.ts`). Composition binds stubs:
  `noGateStatus`, `inMemoryStuckRequests()` and no signal source
  (`apps/web/src/lib/server/composition/changes-adapters.ts`, `wire.ts`).
- `@livespec/contracts` already has `RequestId`, `REQUEST_KINDS` and the events
  `request.opened` / `request.answered` (`packages/contracts/src/events/catalog.ts`).
- `@livespec/references` resolves references with `resolveMany` (one query per
  kind) and indexes items from owning modules' `ItemSource`s; the composition
  passes only `referenceSources` from the wiring, and no production source exists
  yet (no `change` or `requirement` items are indexed in the built app).
- `@livespec/inputs` enqueues Inputs idempotently by key with classes `answer`,
  `instruction`, `signal`, `notice`; composition adapts it in `inputSinkOf`.
- Dialog drafts live in `apps/web/src/lib/features/dialogs/server/drafts.repository.ts`
  keyed `<kind>:<id>` with `clear(key)`.
- Package shape to copy: `packages/changes` (pure `domain/`, `server/` service
  with `transact` + `publishAfterCommit`, `store/` Kysely repository and
  migrations, `fakes/`, `testing/` contract suites; repo guards in
  `tests/repo/changes-guard.test.ts`, `tests/repo/changes-entries.test.ts`).

## Goals / Non-Goals

**Goals:** the Request aggregate and service for the nine kinds; the four
acceptance criteria of #23; real gate, Stuck and `open-request` adapters for
`changes`; the `request` reference item source; one-call UI reads.

**Non-Goals:** dialogs and remote functions (#53–#55), notifications (#60),
finding dispositions (#25), editing units / difficulty / build mode on the Plan
gate (#24, #54), MCP tools that open requests (`mcp-tools-change`), the item
sources of other modules.

## Decisions

### D1. Package and entries

`@livespec/requests` at `packages/requests`, runtime dependencies
`@livespec/contracts`, `@livespec/references` (root entry for `Reference`,
`ReferenceKind`; `./server` type `ItemSource`), `@livespec/store`, `kysely`,
`valibot`. Not `@livespec/changes`: every change fact reaches it through a port
or from the caller.

Supersedes two details of `brainstorm.md` (found in spec review):
`request.revised` carries `revision` (content revision), not the record
`version`; gates have the single option `approve`, and Request changes is a
separate command available on every kind.

| Entry | Holds |
|---|---|
| `.` | domain types and rules, the requests service (agent and application commands, reads, queries for adapters), ports, migrations, SQLite repository, the `request` item source |
| `./user` | `createUserAnswers(deps)`: `answer`, `requestChanges`, `discuss` |
| `./fakes` | in-memory repository and a fake of every port |
| `./testing` | repository contract suite |

Why a separate `./user` entry: the rule "no code path lets an agent answer" is
enforced structurally. A repository guard (`tests/repo/requests-guard.test.ts`)
fails when any file under `packages/` other than `packages/requests`, or any
file outside `apps/web/src/lib/features/**/remote/`,
`apps/web/src/lib/features/**/server/` and
`apps/web/src/lib/server/composition/`, imports `@livespec/requests/user`. The
agent-facing service has no answer method, and the user commands record actor
`user` unconditionally. Alternative rejected: an `actor` argument checked at
run time, because a caller can pass any value.

### D2. Aggregate shape

```text
Request { id, projectId, kind, subject, origin, asker?, content, state,
          round, revision, version, openedAt, idempotencyKey? }
subject  = { kind: "change", changeId, unitId? } | { kind: "shaping", shapingId }
origin   = { sessionId?, phaseId?, phaseKind?, iteration?, unitId?, attempt? }
content  = { ask, whyNow, evidence: Reference[], options: Option[],
             ifNotAnswered: { blocking, onLater }, briefing: Claim[], allowOwnAnswer }
Option   = { id, label, consequence, recommended }
Claim    = { text, evidence: Reference[] }
state    = open | answered{ optionId, ownAnswer?, notes, comments, at }
         | withdrawn{ reason, at }
Round    = { round, content, outcome: changes-requested | answered | withdrawn | open,
             notes?, comments?, at? }
Message  = { seq, author: user | agent, text, at }
```

- `revision` counts content revisions (open = 1, each `revise` or new round +1);
  `version` is the record version (every write +1), used for optimistic
  concurrency and as the reference version of the `request` item.
- `subject` change requires `origin.phaseId`, `phaseKind` and `iteration`; the
  caller (MCP tool layer later, composition adapter for Stuck) reads them from
  the change; shaping subjects need none.
- At most one open gate request per (kind, change, phase, iteration):
  `gate-already-open` otherwise, so `gateApproved` reads one request.
- Gate kinds (`shaping-review`, `define-gate`, `plan-gate`, `ship-gate`) take
  no options from the caller: the application sets the single option
  `approve`; Request changes is a separate command (D5). A Define, Plan or Ship
  gate MUST have a change subject whose `phaseKind` is `specify`, `plan` or
  `ship` respectively.
- `allowOwnAnswer` is accepted only for `question`; the own answer is stored
  under option id `own` with its text.

### D3. Required context validation (pure)

`validateNewRequest(raw)` (valibot at the trust boundary, then domain checks)
returns every problem at once as `incomplete-request` with
`details.missing: string[]` (field paths). Rules: non-empty `ask` (one line),
`whyNow`, `ifNotAnswered.onLater`; at least one evidence reference; non-gate
kinds at least one option; every option a unique id, a label and a
consequence; at most one `recommended`. Evidence resolution is a second step in
the service: every evidence reference must resolve (`current` or `changed`);
any `missing` reference refuses with `unresolved-evidence` listing them. Briefing
claims are never a refusal: on read a claim is `supported` only when it has at
least one evidence reference and all of them resolve; otherwise `unsupported`.

### D4. Evidence resolution port

`EvidenceResolver.resolveMany(projectId, refs) → EvidenceResolution[]`
(reference, status `current` / `changed` / `missing`, current version), input
order, one call per open and per read. Composition binds an adapter that
resolves `change` references through the changes repository on the store
(`byIds`, version = change version) and every other kind through
`ReferenceSearch.resolveMany`; `request` references resolve through the
index fed by D9. Reason: the index has no production item sources for changes
yet, and application-raised Stuck requests cite the change; without this the
acceptance rule "at least one resolvable reference" would refuse them.

### D5. Answers, rounds and staleness

- **Content version** is the string `<revision>|<kind>/<id>@<current version>,…`
  over the evidence in content order, skipping `change` and `session`
  references (their versions move with every step row, which would make Stuck
  and gate requests stale for unrelated reasons), computed on read from the
  resolutions; gates must therefore cite at least one other item (spec items,
  units, documents) or they are `incomplete-request`. The application-raised
  Stuck request cites only its change: its version is its revision, and
  Request changes on it is refused `no-asker` (nobody can revise it);
  `get` returns it. `answer` and `requestChanges` take the content version the
  user saw and recompute it; a mismatch refuses `stale` (an evidence item edited
  or gone, or a revision). Reason: staleness covers changes to the items the
  request is about, not only to the request text.
- `answer(id, { optionId, ownAnswer?, notes?, comments?, contentVersion })`:
  refusal order `invalid-answer` (no option, empty own text), `request-closed`,
  `awaiting-revision`, `unknown-option`, `stale`, then for Define / Plan gates
  `open-findings` (D6). A lost optimistic write is re-decided once on the
  stored request, so the loser of two concurrent answers gets `request-closed`. Success: state `answered`,
  round outcome `answered`, `request.answered`, one `answer` Input to the asker
  (key `request:<id>:answer`), draft `request:<id>` cleared after commit
  through port `AnswerDrafts.clear(key)` (composition: the dialog drafts
  repository). Refusals keep the draft.
- `requestChanges(id, { notes, comments?, contentVersion })`: notes required
  (`invalid-answer` otherwise); the round closes with outcome
  `changes-requested`, `request.changes-requested` is published, one `answer`
  Input with the notes and comments goes to the asker (key
  `request:<id>:round:<n>`); the request stays `open` but cannot be answered
  until the asker calls `revise` (state `open` with `awaitingRevision`;
  answers refuse `awaiting-revision`; the draft is cleared; the request is
  left out of `listWaiting` and of the `open-request` signal, since the user
  cannot act on it).
- `revise(id, content)` (agent / application): validated like open; starts round
  n+1 if the previous round was closed by Request changes, otherwise replaces
  the open round's content; revision +1; `request.revised`.
- No default option exists; reads mark `recommended` only.

### D6. Gate findings

Port `ReviewFindings.ofPhase({ changeId, phaseId, iteration, review: "spec" | "plan" })`
returns `{ ran: boolean; findings: { id, title, severity, disposition?, open }[] }`.
Opening a Define gate (review `spec`) or Plan gate (review `plan`) refuses
`open-findings` with `details.findings` when `ran` and any finding is open;
`ran: false` never blocks. `answer` with `approve` re-checks and refuses the
same way. `get` of a gate returns every finding with its disposition.
Composition default: reports `ran: false` until `review-findings` #25 binds its
adapter (recorded in Risks).

### D7. Discussion

`discuss(id, text)` (user entry) appends a `user` message and enqueues one
`instruction` Input to the asker (key `request:<id>:msg:<seq>`);
`reply(id, sessionId, text)` (agent side) appends an `agent` message and is
refused `not-the-asker` from another session. Neither changes state, round or
revision; discussing a closed request is refused `request-closed`.

### D8. Asker and Inputs

`asker` is the session that opened the request. Application-raised requests
(the Stuck request of the change-iterations cap) have no asker; their Inputs go
to the subject change's main session through port
`MainSessionOf.of(changeId) → SessionId | undefined` (composition: the changes
repository on the store, as `main-session-request.ts` does; never the changes
service, see D13). No session → the Input is skipped and a warning is
logged (ids only), the answer itself still commits. Port `RequestInputs.enqueue`
has the `InputSink` shape plus `class`; composition adapts the Input queue.

### D9. Events, item source and withdrawal

- Events (added to the catalog): `request.revised { requestId, round, revision }`,
  `request.changes-requested { requestId, round }`,
  `request.withdrawn { requestId }`; existing `request.opened` and
  `request.answered` unchanged. Published after commit with
  `publishAfterCommit`, like `changes`.
- `requestItemSource`: handles the five request events, upserts kind `request`
  with `version`, title = ask, text = why now + option labels, state =
  `open` / `answered` / `withdrawn`, open flag = state open.
- `attachRequestLifecycle(bus, service)`: on `change.abandoned` and
  `change.merged` every open request of that change is withdrawn (actor
  `application`). Subscriptions follow `session-pool/src/server/change-events.ts`.

### D10. Queries for the changes adapters

The service exposes `gateApproved(changeId, phaseId, iteration)` (a gate
request of that change, phase and iteration answered `approve`),
`gateRequested(changeId, phaseId, iteration)` (a Plan gate request exists for
that iteration, any state: the escalation), `raiseIterationStuck({ projectId,
changeId, origin, iterations, reason })` (the composition adapter reads the
project and current phase from the changes repository on the store; ask "Change
iterations cap reached (<n>)", why now = reason; idempotent key
`stuck:<changeId>:<iterations>`,
application options `continue` (allows the return) and `stop`, evidence = the
change reference, blocking), `stuckAnswer(changeId, id)` → `allowing` /
`not-allowing` / `pending` (withdrawn → `not-allowing`) and
`openBlockingByChange(projectId)` → map of change id to `{ requestId, ask }`
of its open blocking requests (not awaiting revision). These queries are a
narrow `RequestQueries` view of the service, so the adapters depend on a
`Pick`. Composition adapts them to `GateStatus`, `StuckRequests` and a
`StatusSignalSource` (`open-request` with the ask as detail) in a new
`apps/web/src/lib/server/composition/requests-adapters.ts`; the stubs
`noGateStatus` and `inMemoryStuckRequests` are deleted. Reason: keeps
`@livespec/requests` free of a dependency on `@livespec/changes`, like the
existing `changes-adapters.ts` pattern.

### D11. Storage

Module `requests`, migration `<timestamp>_requests_create_tables`:
`request` (id pk, project_id, kind, subject_kind, change_id, shaping_id,
unit_id, origin json, phase_id, iteration, asker, state json, is_open,
awaiting_revision, blocking, round, revision, version, content json,
opened_at, idempotency_key; unique (project_id, idempotency_key); index
(project_id, is_open), (change_id, kind, phase_id, iteration), (shaping_id)),
`request_round` (request_id, round, content json, outcome, notes, comments
json, at; pk (request_id, round); the chosen option lives in `state`),
`request_message` (request_id, seq, author, text, at; pk (request_id, seq)).
`listWaiting` and `listByItem` are one select each on `request`; `get` reads the
request, its rounds and messages (three selects on its id, no per-row
queries), one `resolveMany` over the distinct references of evidence and
claims, and for gates one `ReviewFindings` call.

### D12. Observability

Every command and read is a span `requests.<name>` with `request.id` /
`project.id`; refusals set `error.code` (the `traced` helper from
`@livespec/contracts/app`). Logs carry ids and codes only, never ask, notes or
message text.

### D13. Command shape and composition (from plan review)

- **Ports outside the unit.** The store has one connection, so a port called
  inside `transact` deadlocks. Every command follows `changes`'
  `run-command.ts`: read the request and gather port facts (evidence
  resolutions, findings) outside the unit; decide and save inside it,
  re-deciding once on a version mismatch; publish after commit; then run the
  effects (Inputs, draft clearing, warnings).
- **No service cycle.** `@livespec/di` detects cycles on the resolution path
  captured by a factory's resolver, so changes ⇄ requests through lazy
  closures would throw `CycleError` at the first cross call. Only the changes
  service depends on the requests service; every change fact the requests side
  needs (change versions, main session, current phase) is read through
  `sqliteChangeRepositories(store)`.
- **Lifecycle start.** A `RequestLifecycleToken` singleton subscribes on
  creation and unsubscribes on disposal; `startRequests(scope)` resolves it
  and is called from `composeApp` next to `startSessions` and from the test
  support.

## Risks / Trade-offs

- [Until `review-findings` #25 binds `ReviewFindings`, the default reports no
  review ran] → gates are not blocked by findings in the built app; the rule is
  proven with the fake; #25 owns binding the adapter.
- [Evidence of kinds other than `change` and `request` resolves only once the
  owning modules add item sources] → agents cannot open requests citing those
  kinds in the built app yet; no agent can open requests before
  `mcp-tools-change` anyway.
- [A gate request left open when its change returns to an earlier phase stays
  open] → it no longer counts (approvals are per iteration); withdrawal on
  return is left to the UI changes if needed.
- [Content version recomputation resolves evidence on every submit] → one
  `resolveMany` call; acceptable.
- [Inputs and draft clearing run after commit without an outbox: a crash in between loses them] → the answer and its event are committed and move the workflow; the user can re-send notes; `uow.enqueueEffect` can make them durable later.
- [Inputs skipped when no session exists] → logged; the answer still moves the
  workflow through its event.

## Migration Plan

New tables only; a data directory from before the change migrates forward
(composition test like the existing "Data directory from before the changes
migrations"). In-memory Stuck requests of a running app are lost at restart, as
today. Rollback: revert the commit; the `requests` tables are unused by older
code.

