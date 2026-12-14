## Design Summary

**Intent.** A Shaping is how new work enters a project (D15): an idea, a routed
chat message or an issue never becomes a change directly. The Shaping aggregate
records what was investigated and discussed, holds the structured brief, asks
for the Shaping review, and on approval creates the changes (not started) and
queues the forge writes. It is the source of truth that `mcp-tools-shaping`
#39, `orchestrator` #44, `ui-board` #51 and `ui-review-shaping-define` #53
build on. Sources: issue #22; `01-workflow.md` §4; `20-agents.md` › Shaping
(Concept, Flow, Shaping brief, What a created change carries), › Issues in
shaping (decided), › Shaping list and page (decided); `30-platform.md` §1b, §4
(Which pack a change uses).

Scope, out of scope and acceptance criteria are settled by the issue; the issue
lists no open questions. The design below confirms it and fills the gaps the
design docs leave, each marked **(our call)**.

### Lifecycle

```text
open ──▶ queued ──(slot frees)──▶ active ── submitBrief ──▶ in review
            │                       ▲  sources, related issues,     │
            │                       │  findings                     │
            │                       └──── request changes ◀─────────┤
            │                                                       │ approve
            └── decline (any time before approval) ─▶ declined      ▼
                                                                 approved
```

- **Open** from a routed message or from one or more issues; each source is
  stored with its version (message id, issue number with its updated-at or
  comment count). The project's workflow pack version is resolved and pinned
  at open (`shaping.workflow_pack_version_id`) and never changes.
- **Add sources** at any time while open (the user can add inputs during the
  discussion). An open Shaping that the routing points to receives them.
- **Related issues** found by the agent's search (open and recently closed) are
  recorded separately from sources, each with the reason it is related.
- **Findings**: each checked claim with status `confirmed`, `refuted` or
  `unclear` and evidence (file and line, command and output, link). Questions
  to the user are requests owned by `requests` #23; the Shaping only sees
  whether one is pending.
- **Brief** (structured record): sources, related issues, findings, the user's
  decisions in their words, the proposed outcome (new changes · amend an
  existing change · fix without a spec change · no change, with reason), and
  per proposed change: base name, intent, scope, out of scope, affected
  capabilities and requirements, constraints and decisions, open questions for
  define, priority, `dependsOn` (within the brief or existing changes), work
  profile tags, and the source issues it covers.
- **Submit brief** validates the whole brief and opens one `shaping-review`
  request. A request-changes answer starts a new round (a new timeline row);
  the agent revises and submits again.
- **Approve** (all or nothing, one transaction): create every proposed
  change not started, in `dependsOn` order, each with its context package (its part of the brief,
  the findings and decisions, the sources, references to affected docs) and a
  link to the Shaping; the final names come from `change-lifecycle`. Queue the
  forge effects; publish `shaping.approved` with the created change ids.
- **Decline** with a reason: no change, no forge write.
- **Every command is atomic (user decision).** Each command commits whole or
  leaves nothing. A failed or refused approval creates no change, so a later
  request-changes or decline never leaves a change behind; submitting a brief
  and opening its review request commit together; a Shaping that ends
  activates the next queued one in the same commit.

### Forge effects (after approval only)

- Each issue a created change covers gets the label `livespec:<final name>`.
- Each source or related issue that a change covers gets exactly one comment
  for this approval, naming the changes.
- A created change that covers no issue gets exactly one new issue (created
  once, not kept in sync), labelled with its name.
- Nothing is written to the forge before approval; the writes go through the
  store's effects outbox with idempotency keys, so a retry never doubles a
  label, comment or issue.

### Status, concurrency and pack lock

- **Derived status**, read, never stored: `queued`, `waiting-for-you` (the
  review or a question waits for the user), `investigating` (no finding yet),
  `discussing`, `approved`, `declined`.
- **Concurrency (our call):** the Shaping service limits open active Shapings
  per app by `limits.shapingSessions`; extra Shapings stay `queued` and are
  activated in open order when an active one ends (approved or declined). The
  session pool's `shapingSessions` slot limit only counts running turns, while
  a Shaping is mostly an idle conversation, so the pool limit alone would not
  queue them.
- **Pack holder:** every open (not approved, not declined) Shaping holds the
  project's pack lock; the Shaping holder source is bound next to the change
  holder source, so a pack switch names it.

### Reads for the UI

`listShapings(projectId)` returns every Shaping of the project with its
sources, derived status, round and change links in one call, with a fixed
number of queries whatever the number of rows (`30-platform.md` §1b).

### Goals, non-goals, anti-goals

- **Goals:** the four acceptance criteria of #22; a stable service and ports
  for #39, #44, #51 and #53.
- **Non-goals:** UI screens, MCP tools, routing, the shaping agent session and
  its prompt, PRs as inputs (backlog), merging two Shapings, closing issues,
  answering requests (owned by `requests` #23).
- **Anti-goals:** any forge write before approval; a second comment or a
  duplicate issue on retry; a Shaping changing pack after open; any change
  left behind by an approval that did not complete; any half-done command.

## Alternatives Considered

### Alternative A: Shaping inside `@livespec/changes`
- **Approach**: add the Shaping as a second aggregate of the changes package.
- **Pros**: one package, direct access to the change repository and names.
- **Cons**: mixes two aggregates with separate lifecycles; the changes package
  grows a forge dependency it does not need; `change-lifecycle` is merged and
  owns that package.
- **Why not chosen**: breaks the one-aggregate-per-module layout and couples
  the change lifecycle to forge effects.

### Alternative B: Queue Shapings by session-pool slots only
- **Approach**: no limit in the Shaping service; `queued` comes from the pool's
  `shapingSessions` slot limit.
- **Pros**: one limit, no duplicate counting.
- **Cons**: the slot is held only while a turn runs, so every Shaping would be
  "running" and none `queued` while they wait for the user; the board could
  not show the designed `queued` state.
- **Why not chosen**: does not meet "concurrency limit (`queued`)".

### Alternative C: Call the forge directly on approval
- **Approach**: after the approval commit, call `ForgePort` inline.
- **Pros**: simpler, no outbox handlers.
- **Cons**: a crash or forge outage after commit loses the writes or, on retry,
  doubles them; no backoff or failure reporting.
- **Why not chosen**: the effects outbox already gives store-first, act-after
  with idempotency keys; exactly one comment and one issue need it.

## Agreed Approach

A new package `@livespec/shapings`, shaped like `@livespec/changes` (pure
domain, service, ports, migration set, SQLite repository, `fakes` and
`testing` entries), owning the Shaping aggregate as described above. Every command runs in one transaction on the shared store: changes are
created and amended through a port that writes in the Shaping's transaction
(new in-transaction operations of `@livespec/changes`), the review request is
opened in the same transaction, forge writes are outbox effects queued in it,
and the review request and pending-question signal sit behind ports with
in-memory fakes until `requests` #23 lands. Revised after the first final
gate: the user rejected a step-by-step approval because a declined or revised
Shaping could leave changes behind.
Chosen over A (module boundary), B (cannot produce `queued`) and C (no
exactly-once forge writes). Approved by the user in the brainstorm.

## Key Decisions

1. One package `@livespec/shapings` for the Shaping aggregate; it does not
   import `@livespec/changes` directly but reaches it through a port.
2. Pack version pinned at open and kept; open Shapings are pack-lock holders.
3. Sources carry versions; related issues are separate from sources.
4. Findings have status `confirmed`, `refuted`, `unclear` with evidence.
5. The brief is a validated structured record; submitting it opens one
   `shaping-review` request through a port; request changes adds a round.
6. Approval creates every proposed change not started, in dependency order,
   with its context package, `shapingId` and final name, in one transaction
   with the Shaping's approval: all or nothing.
7. Forge writes only after approval, through outbox effects: labels and one
   comment per covered issue, one new issue per change without an issue.
8. Decline with a reason ends the Shaping without changes or forge writes.
9. Derived status `queued`, `waiting-for-you`, `investigating`, `discussing`,
   `approved`, `declined`.
10. **(our call)** The service enforces `limits.shapingSessions` on active
    Shapings; extras are `queued` and activated in open order.
11. **(our call)** Amending an existing change from a brief applies only to a
    not-started change (`appendContext`); adjusting a started change is left
    to `requests` / `orchestrator`.
12. `listShapings(projectId)` is one call with a fixed number of queries.
13. **(user decision)** Every Shaping command is atomic; writes into other
    modules on the store go through the same transaction, work outside the
    store through the outbox.

## Open Questions

None.
