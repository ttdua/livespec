## Context

`brainstorm.md` holds the agreed behaviour; this document records how it is
built. Relevant facts from the repository:

- `@livespec/changes` (change-lifecycle) is the template: pure `domain/`,
  `server/` service with ports, `store/` (Kysely migrations and repository),
  `fakes` and `testing` entries, a repository guard in `tests/repo/`, commands
  traced through `traced` from `@livespec/contracts/app`, events published
  after commit with `publishAfterCommit`.
- `ChangesService.create` already takes `shapingId` and an idempotency key;
  `appendContext` amends a not-started change (no key).
- `@livespec/store` has the effects outbox (`uow.enqueueEffect`,
  `createEffectDispatcher` with handlers, retries, `onFailed`), but no app
  wiring runs a dispatcher yet.
- `@livespec/packs` defines `HolderSource` (kind `change` or `shaping`) and the
  pack switch guard; `wireApp` builds the holder list from the change holder
  source plus adapters.
- `limits.shapingSessions` lives in the app settings service
  (`@livespec/projects`); its changes publish `app.settings-changed`.
- `@livespec/mcp` declares `ProjectForge.forProject(projectId)` → forge port
  and repo; `wireApp` accepts it as an adapter (absent → `unavailable`).
- `requests` #23 is not merged: the Shaping review request and pending
  questions are reached through ports with in-memory fakes.
- Every module shares one SQLite file and `transact` opens `BEGIN
  IMMEDIATE` units; a `UnitOfWork` of the app database type-checks where a
  unit of a smaller table set is expected (checked with `tsc`), so one unit
  can carry writes of several packages without casts.
- The domain event catalog is closed; `usage`'s facts projector switches over
  every event type exhaustively.

## Goals / Non-Goals

**Goals:**
- `@livespec/shapings` with the Shaping aggregate, service, SQLite storage,
  fakes and contract suites.
- Every command is one transaction: it commits whole or leaves nothing,
  including the changes it creates, the review request it opens and the
  queued Shapings it activates.
- Exactly-once forge writes after approval.
- App-wide active limit with `queued` Shapings; pack pin and holder source.
- One-call list read and a per-project version for live refresh.
- Composition wiring, including the first effects outbox dispatcher.

**Non-Goals:**
- UI, MCP tools, routing, opening the Shaping agent session (consumers listen
  to `shaping.activated`), request answering, PRs as inputs, merging Shapings.

## Decisions

### D0. Atomicity rule
Every Shapings command runs in exactly one `transact` unit, and every write it
causes in another module on the same store goes through that unit. Ports that
write (`ChangeCreator`, `ShapingReviews`) take the unit; ports that only read
or live outside the store (`PackPins`, `ShapingLimit`, `ShapingSignals`) are
called before the unit. Work outside the store (forge) is an outbox effect
enqueued in the unit. Events are recorded on the unit and published after
commit, the changes' events first. There is no multi-step state, so nothing
can be left half done.

| Place | Before | Now |
|---|---|---|
| Approval: create changes, append notes | one change-service transaction per change, then a Shaping unit | the Shaping unit, through `createInUnit` / `appendContextInUnit` |
| Submit brief: review request | port call, then the unit (a failed unit left a dangling request) | `ShapingReviews.open(unit, …)` in the unit |
| End of approve/decline: activate queued | a second unit after commit (a crash left a free place unused) | same unit |
| Forge writes | outbox effect in the unit | unchanged |

Rejected: resumable approval with progress records (a declined or revised
Shaping could leave changes behind; extra table, codes and states) and
compensation by abandoning created changes (abandoned names stay taken).

### D1. Package and boundaries
New workspace package `@livespec/shapings` (`packages/shapings`), entries root,
`fakes`, `testing`. Runtime dependencies: `@livespec/contracts`,
`@livespec/store`, `kysely` only; `@livespec/packs` as a dev dependency for the
holder source contract suite. It MUST NOT import `@livespec/changes`,
`@livespec/projects`, `@livespec/mcp` or `@livespec/di`; every other module is
a port, adapted in the composition root. Ports that write take the Shapings
unit (`ShapingUnit = UnitOfWork<OutboxTables & ShapingsTables, DomainEvent>`);
the app adapter passes it on to the owning module's in-unit function, typed
for the app database. The service is generic over `DB extends ShapingsDb`
and takes `dbOf: (db: Kysely<DB>) => Kysely<ShapingsDb>` (reads outside a
unit) and `unitOf: (unit: UnitOfWork<DB>) => ShapingUnit`; Kysely cannot
relate an unresolved `DB` to the Shapings tables, so the composition root,
which knows `AppDatabase`, writes `(x) => x` for both (checked with `tsc`), as
`ReferencesIndexOf` does for references. No cast is needed anywhere. Alternative (import
`@livespec/changes` directly) rejected: couples two aggregates' packages and
their test setups.

### D2. Aggregate shape and storage
Stage is one of `queued`, `active`, `approved`, `declined`; `active` carries
`review: { requestId }` while the current round's brief is in review. Tables
(migration set `shapings`, names prefixed `shaping`):

| Table | Holds |
|---|---|
| `shaping` | id, project, title, stage, round, review request id, pack id, `workflow_pack_version_id`, pack version number, brief (JSON), outcome (JSON: created and amended change ids, no-change reason), decline reason, opened/activated/closed/updated times, version, idempotency key |
| `shaping_source` | shaping, seq, kind, ref, version, title, added at |
| `shaping_related_issue` | shaping, issue number, title, state, reason |
| `shaping_finding` | shaping, seq, claim, status, evidence (JSON), round, recorded at |
| `shaping_step` | timeline rows (seq per Shaping, kind, time, actor, round, detail) |
| `shaping_board` | per-project Shapings version |

Saves are optimistic on `version`, as in `changes`. Domain functions are pure
and return the next state, steps and events; the service runs them in one
`transact` unit.

### D3. Sources with versions
Kinds: `issue` (number, version, title), `message` (message id, version) and
`reference` (reference string, version). Adding the same kind/ref/version
again is a no-op; a new version is a new row, so the brief and the context
package cite the version read. Lists show the latest version per source.

### D4. Brief model and validation
The brief is validated whole (issues with dotted paths, code
`invalid-brief`): decisions (user's words), proposed changes, amendments, and
`noChangeReason` (required exactly when there are no proposed changes and no
amendments). A proposed change has base name (change-lifecycle's pattern and
length, checked locally so a bad name fails at submit, the final name still
comes from `change-lifecycle`), intent, scope, out of scope, affected
references, constraints, open questions, priority, `dependsOn` entries that
name either another proposed change by index or an existing change id, work
profile tags, and `covers` (issue numbers among the Shaping's issue sources and
related issues). Bases are unique within the brief; proposed dependencies MUST
NOT form a cycle. An amendment names an existing change, a note and `covers`.

### D5. Review round
`submitBrief` (agent or user) validates the brief, then in one unit opens the
review request through `ShapingReviews.open(unit, …)` with key
`shaping:<id>:review:<round>`, stores the brief and the request id and records
the row; `unavailable` rolls back (`review-unavailable`). While in review only
`addSources`, `approve`, `requestChanges` and `decline` are allowed; findings,
related issues and another brief are refused with `brief-in-review`.
`requestChanges(note)` leaves review and increments the round. `approve`,
`requestChanges` and `decline` are user actions (`actor-not-allowed`
otherwise); `requests` #23 will call them when the user answers. Until then
the composition binds a stateless reviews adapter (request id derived from
the key, nothing stored); `requests` replaces it
with one that writes its request rows through the same unit.

### D6. Approval in one transaction
`approve` validates outside the unit (actor, stage), then in one unit:
1. Reload the Shaping (stale version → re-run the unit, at most 3 times).
2. `ChangeCreator.stages(unit, projectId, ids)` for amended changes and
   existing `dependsOn` ids; refuse `amend-not-allowed` / `invalid-brief`.
3. Create proposed changes in topological order (ties by index) through
   `ChangeCreator.create(unit, …)` with key `shaping:<id>:<round>:<index>`,
   mapping proposed dependencies to the created ids.
4. Append amendment notes through `ChangeCreator.appendNote(unit, …)`.
5. Set `approved` with the outcome, record the row, enqueue forge effects,
   activate queued Shapings (D8), bump the Shapings version.

A refusal from step 3 or 4 (`change-refused` with step and code) throws a
typed rollback inside the unit, so the earlier steps roll back; the service
returns the refusal. After commit: publish the changes' events, then
`shaping.approved`, then `shaping.activated`; wake the effect dispatcher.

`@livespec/changes` gains `createInUnit`, `appendContextInUnit` and
`stagesInUnit` (delta on `change-lifecycle`), typed for the changes unit
(non-generic, so the app unit is accepted as is) and built from the same
decide functions as the service, run on a given unit, recording events on
it. They bump the board once per unit and project (a per-unit marker),
keeping "Board version". The existing service
methods become thin wrappers that open their own unit, so behaviour and tests
of change-lifecycle stay the same. This is a public API addition to a merged
package, approved by the user.

### D7. Forge effects
Enqueued in the approving unit, so nothing is written before approval and a
rolled-back approval writes nothing; handlers run after commit. Kinds and keys:

| Kind | Key | Payload |
|---|---|---|
| `shaping.issue-label` | `shaping:<id>:label:<issue>:<label>` | project, issue, label |
| `shaping.issue-comment` | `shaping:<id>:comment:<issue>` | project, issue, body |
| `shaping.change-issue` | `shaping:<id>:issue:<change id>` | project, change name, title, body |

Labels: `livespec:<name>` on every issue a created or amended change covers
(final name of a created change, existing name of an amended one; the
existing name comes from `ChangeCreator.stages`). Comments: one per issue
among the issue sources and covered issues, naming the changes covering it,
or every change when none covers it, or the no-change reason. Uncovered
related issues get nothing. A created change
that covers no issue gets one `shaping.change-issue` effect. Handlers (exported
as `shapingEffectHandlers(forgeOf)`) resolve the project's forge through a
`ShapingForge` port; the issue handler first lists open issues and skips
creation when one already has the label, and the planned comment body ends
with `<!-- livespec:<effect key> -->` and the comment handler skips an
issue that already has a comment containing it, because outbox delivery is at least once. Labels are
ensured with a fixed colour constant. The forge adapter separately prefixes its own author marker line
(`withMarker`); the effect-key line is part of the planned body.

### D8. Concurrency and activation
`ShapingLimit.max()` reads `limits.shapingSessions` before the unit. `open`
looks its key up again and counts active Shapings app-wide inside its unit
(immediate transactions serialise units) and stores `active` when below the
limit and nothing is queued, otherwise `queued`. Approve and decline activate queued Shapings
oldest first (open time, then id) inside their own unit, recounting there;
the unit bumps the version of each touched project once at its end; `activateQueued()` does the same in one unit
and is called by the composition root on `app.settings-changed` and at start.
Each activation records an `activated` row and publishes `shaping.activated`,
which the session owner uses to open the Shaping session. Rejected: using the
pool's slot ledger (holds slots only during turns, see brainstorm
Alternative B).

### D9. Derived status
Read-only: `queued` / `approved` / `declined` from the stage; an active
Shaping is `waiting-for-you` when in review or `ShapingSignals` reports a
pending request for it, otherwise `discussing` when it has a finding, else
`investigating`.

### D10. Pack pin and holder source
`open` resolves `PackPins.pin(projectId)` before the unit; failures
(`project-not-found`, `pack-not-installed`) store nothing. The pin is never
updated. `createShapingHolderSource(repo)` returns `queued` and `active`
Shapings as `{ kind: "shaping", id, title }`.

### D11. Reads and events
`listShapings(projectId)` reads shapings, latest sources and finding counts
with one query per table and calls each signal source once. `get`, `timeline`
and `shapingsVersion(projectId)` complete the reads. New events
`shaping.activated` `{ shapingId }`, `shaping.declined` `{ shapingId }` and
`shaping.step-recorded` `{ shapingId, step }` (`sources-added`,
`related-issues-recorded`, `findings-recorded`, `brief-submitted`,
`changes-requested`) join the closed catalog; `usage`'s projector ignores
them. Every unit that appends a step bumps the project's Shapings version by
one.

### D12. Composition
`wireApp` migrates `shapings`, binds `ShapingsToken` with adapters: pack pins
over the packs service, `ChangeCreator` over the changes in-unit functions (with the changes deps), the limit over the
app settings service, reviews (`shapingReviews` adapter, absent → stateless),
signals (absent → none), forge per project over the `projectForge` adapter.
It adds the Shaping holder source to the holder list, builds one
`EffectDispatcher` over the store with the Shaping handlers and an `onFailed`
that logs, wakes it on `shaping.approved`, retries every `failed` effect and
starts it after composition, stops it on disposal before the store
closes, and subscribes `activateQueued` to `app.settings-changed`.

## Risks / Trade-offs

- [Approval holds the write lock for the whole creation] → a brief proposes a
  handful of changes; each create is a few indexed statements, far below the
  store's busy timeout.
- [A future `requests` adapter that cannot write in the unit] → the port
  contract requires in-unit writes; `requests` must provide them, or the
  review row is created by the Shapings unit and mirrored by an event.
- [Forge adapter absent or failing] → effects retry with backoff (three
  attempts), then are `failed` and logged; the composition root retries every
  `failed` effect at the next start, so nothing is lost. The Shaping stays
  approved (forge writes are follow-up work, not part of approval).
- [Local copy of the change-name pattern drifts] → a test feeds the same
  examples as change-lifecycle's name scenarios; the changes service still
  validates.
- [The built app has no project forge adapter yet (`compose.ts` passes none)]
  → Shaping effects fail `unavailable` and are retried at every start until
  the forge-backed adapter is wired (owned by a later change); nothing is lost.
- [Activation via settings event misses a change made while the app was down]
  → `activateQueued` also runs at start.
- [Issue or comment effect retried after a crash] → the label check and the
  comment marker skip the second write.

Other aggregates (change lifecycle, requests, reviews) are out of scope
for this rule here; discussed in ttdua/livespec#165.

## Migration Plan

Additive: a new migration set and new tables; no existing table changes. The
dispatcher starts with an empty outbox. Rollback: drop the binding; tables stay
unused.

## Open Questions

None.
