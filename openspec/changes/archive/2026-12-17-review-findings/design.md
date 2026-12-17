## Context

Three merged modules wait on this change through stubs in the composition root:
- `noReviewFindings` (`apps/web/src/lib/server/composition/requests-adapters.ts`): every Define and Plan gate sees "no review ran".
- `noUnitReviews` (`units-adapters.ts`): no unit has a review.
- `nextPhase` exit checks (`wire.ts`, `changesDepsOf`): only the units check is bound.

The settled rules come from issue #25. The disposition model, the user decision for unhandled findings and the deferred read come from `brainstorm.md`. This document only records how they are built.

What already exists:
- The `finding` reference kind (`packages/references/src/domain/kinds.ts`).
- The `review.finished` event in the catalog (`packages/contracts/src/events/catalog.ts`).
- `review_rounds: 3` under `loops` in the bundled pack.
- Session roles `reviewer` and `verifier`.

## Goals / Non-Goals

**Goals:**
- One package that owns review rounds, findings, verdicts, rebuttals, routing proposals, dispositions and the finding decision.
- The real adapters for the `PhaseExitCheck`, `ReviewFindings` and `UnitReviews` ports, which replace the three stubs.
- The reads `listFindings`, `listDeferredFindings` and `incomingFindings`, each answered with a fixed number of queries.

**Non-Goals:**
- MCP tools. Owned by #40, whose issue body now lists `submit_verdicts`, `close_findings`, `request_finding_decision`, the review-related `get_status` fields (open findings, pending decisions, incoming findings, the project's deferred findings) and the review dispatch.
- Dispatching reviewers and choosing personas by tags. Owned by #43, which calls `openRound` with the persona it picked.
- Fix-loop rounds. Owned by `units` and #43.
- Ship gate UI (#55).
- Posting findings to the PR.
- Creating forge issues.

## Decisions

### D1. New package `@livespec/reviews` modelled on `@livespec/units`
- **Layout:** `packages/reviews` with:
  - `domain/`: pure.
  - `server/`: service, ports, deps, lifecycle, item source.
  - `store/`: migrations `reviews`, SQLite repository.
  - `fakes/`: in-memory repository and port fakes.
  - `testing/`: repository contract suite.
- **Runtime dependencies:** only `@livespec/contracts`, `@livespec/references`, `@livespec/store`, `kysely` and `valibot`.
- Other modules are reached through ports bound in the composition root, the same way `units` reaches `changes` and `requests`.
- **Why:** a single shape across workflow packages. It also avoids the cycle: `changes` depends on exit checks, `units` depends on `UnitReviews`, and both are served by this package.
- **Alternative rejected:** putting reviews inside `units`. Review rounds also run in `specify` and `plan` phases, where no unit exists.

### D2. Aggregate boundaries
- **Round:** its id, the change, the phase (id, kind, iteration) and the **subject**.
  - The subject is the whole change or one unit, plus an optional persona.
  - The round also stores the reviewer session, the `HEAD` sha read when the round opens, the advisory flag, its state (`open` or `completed`) and an optional summary.
- **Finding:** belongs to one round. It holds:
  - severity (`critical`, `major`, `minor`, `nit`)
  - category (`defect`, `decision`, `out-of-scope`, `lowered-standards`)
  - title
  - location (a file path with an optional line, or a reference)
  - evidence and the suggested fix
  - the routing proposal, the verdicts (submitted in batches by `submitVerdicts`, latest first, history kept) and the rebuttals
  - the decision link and the disposition
- Each command is one `transact` unit with optimistic retry, following the units `run-command.ts` pattern. Events are published after commit.
- **Subject key:** `(changeId, phaseId, unitId?, persona?)`, across the iterations of a phase. The round number, the cap and the re-review rule all count per subject key, so returning to an earlier phase neither resets the cap nor hides an open finding.

### D3. Rounds at `HEAD`
- `openRound` reads the change branch head through a `ChangeHeads` port and stores it as the reviewed sha. A round is therefore pinned to the code it reviewed.
- `review-clean` compares the latest round of each subject with the current head. Any later commit makes the round stale until a new round opens.
- **Alternative rejected:** reading the head at `complete_review`. That would hide commits made during the review.

### D4. Routing is a pure function on submit
- `route(finding, unitFiles)` is evaluated in this order:
  1. `lowered-standards` forces severity `critical`, then continues as a defect.
  2. `decision` → `question`.
  3. `out-of-scope` → `follow-up`.
  4. A finding of a unit-subject round → `reopen-unit` with that unit.
  5. A defect whose path matches a unit's files → `reopen-unit` with the first such unit in plan order.
  6. Any other finding → `fix-here`.
- **Path match:** a unit file entry matches when it equals the path, or when it ends with `/` and the path starts with it.
- Dropped units are excluded.
- The unit files come from a `UnitFiles` port, read once per submit call.
- The proposal is stored with the finding and never closes it.

### D5. Dispositions and who records them
- **`fixed`:** takes a commit sha or a reference to the revised spec item or plan unit.
  - A finding with a file location needs a commit. The `FixEvidence` port must report a green, merged finish receipt of a unit of the change whose unit head is that commit or a descendant, and the commit must not be an ancestor of the round's reviewed sha (a fix comes after the review). A commit no unit receipt covers is refused with `fix-not-verified`, with a message naming the unit path. Receipts already store the unit head sha and both Verify results, so the adapter reads unit receipts from the units store and asks `GitPort` about ancestry, and no Verify schema changes. Verify runs store no tested commit, which rules out run-based evidence. Code fixes therefore always go through a unit: a reopened unit, or a fix unit added by amendment. This matches "a `fixed` disposition comes from the normal fix work".
  - A finding with a reference location needs a reference whose current version is later than the version stored at submit and not later than the current version (`FixEvidence.refVersion`). The finding stores that version at submit.
- **`rejected`:** takes a reason and an optional verification (a Verify run id or a text).
- **`moved-to-change`:** takes a target change id and a reason. Through the `ChangeFacts` port, the target must be a change of the same project, other than the origin, and not closed.
- **Recorded by the agent:** `fixed`, `rejected` and `moved-to-change`, through the batch command `closeFindings`. Each item is answered on its own.
- **From the user only:** `new-change` and `needs-shaping`. They are refused in `closeFindings` with `user-decision-required`.
- A disposition is final. A finding cannot be reopened; a repeated problem is a new finding in a new round.

### D6. Finding decision through a `scope-decision` request
- `requestFindingDecision(findingId, input)` requires:
  - the reason the finding is not fixed here
  - a proposed new change name (kebab-case)
  - a Shaping title
  - a consequence for each of the four options
  - an optional recommended option
- The `FindingDecisions` port opens a `scope-decision` request about the change. Its contents:
  - The origin is read from the change.
  - The asker is the main session.
  - Evidence: the finding and the change.
  - Options: `fix-here`, `new-change`, `shaping` and `skip`. `skip` is marked `requiresNotes`.
  - It is blocking.
  - Idempotency key: `finding:<id>:decision:<n>`.
- Required context is filled from the input: ask `Finding: <title>`, why-now the reason, and an if-not-answered text saying the finding stays open and blocks.
- The finding stores the request id. A second request while one is pending is refused with `decision-pending`.
- A pending decision ends only by an answer or a withdrawal: on change abandon or merge as in `requests`, or by reviews itself when the finding is closed `fixed` while pending (the fix work may finish first), through a `withdraw` on `FindingDecisions`. `rejected` and `moved-to-change` wait for the user, and also wait while an answered `new-change` or `shaping` effect has not recorded its disposition; the effect re-reads the finding and creates nothing when it is closed.
- **Why `requiresNotes`:** `requests` allows own answers only for questions. An option flag is the smallest addition that makes "skip" carry the user's reason.

### D7. Applying the answer: record, outbox effect, idempotent creators
- The lifecycle subscribes to `request.answered` and `request.withdrawn`, the same way `units` does in `lifecycle.ts`. On an answer to a finding decision:
  - **`fix-here`:** records the user's choice on the finding and re-routes it: `reopen-unit` when its file is in a unit's files, `fix-here` otherwise. The fix work is the fix loop's (#43). The finding stays open until `fixed`.
  - **`skip`:** closes the finding `rejected`. The reason is the user's notes.
  - **`new-change`:** calls `FollowUpWork.createChange`, then records `new-change` with the change id.
    - Key: `finding:<id>`.
    - Base name: the proposed name.
    - `dependsOn`: the origin change while it is open; `followUpOf` the origin change once it is closed.
    - Context summary: the finding title and both reasons. References: the finding as `ref:finding/<id>@<item version>`. The version is captured before the disposition is recorded, so the reference shows as `changed`; this is accepted, and `read_item` returns the current finding.
    - Priority: the origin change's priority. The full finding reaches the new change only through incoming findings (D8), so it is not delivered twice.
  - **`shaping`:** calls `FollowUpWork.openShaping`, then records `needs-shaping` with the Shaping id.
    - Key: `finding:<id>`.
    - Title: the proposed title.
    - Source: a `reference` source with ref `ref:finding/<id>@<item version>` and the finding text as content.
  - The disposition reason is the agent's reason plus the user's notes when given.
- **Retry:** for `new-change` and `shaping`, the answer is stored on the finding in one transaction with an outbox effect `reviews.follow-up` (key `finding:<id>`). The existing effects dispatcher runs the effect with backoff: it creates the work through `FollowUpWork`, then records the disposition. A transient failure is retried without an app restart, and the finding stays open and blocking until the disposition is recorded.
- If the finding is already closed (for example `fixed` while the decision was pending), the answer is recorded and nothing else happens.
- Accepted edge: if the finding is closed `fixed` after the effect created the change and before the disposition is recorded, the not-started change remains. It is visible on the board, and the user can abandon it. No finding is lost.
- The lifecycle finds the finding by `findingByDecisionRequest(requestId)` and ignores every other request. It reads the option and notes through `FindingDecisions.answered`, because `request.answered` carries no notes.
- The effect handler is merged into the dispatcher's handler map and resolves the reviews service lazily. A `reviews.changed` subscription wakes the dispatcher, and `resumeDecisions` runs before the dispatcher starts.
- A withdrawal clears the pending link; the finding stays open.
- **Recovery:** `resumeDecisions()` runs at app start. It reads, through `FindingDecisions`, the answered decision requests of findings that have a pending decision but no recorded answer (an event missed during a crash), and records them. This is safe because both creators are idempotent by key.
- **Alternative rejected:** in-unit creation through the changes unit of work. It would add an in-unit port to `changes` and `shapings` that only this module uses. Shapings has no in-unit open, and issue #165 is still deciding the cross-aggregate rule. The outbox effect with idempotent creators is the rule `shapings` already uses for work outside its aggregate.

### D8. Incoming findings reach the target change
- `incomingFindings(changeId)` lists the findings whose disposition targets the change (`moved-to-change` or `new-change`), with the origin change, the reason and the finding content.
- **Not started target**, or a started target with no stored main session: `changes` appends them as a `## Incoming findings` section of the context Input it delivers at Start or `ensureMainSession`, through a new `IncomingFindings` port.
  - The key and the Input order stay the same.
  - The "Main session" requirement changes only by that section.
- **Target whose context Input is already enqueued** when the disposition is recorded (checked through `HandoffInputs`): reviews enqueues one `instruction` Input to its main session with key `finding:<id>:handoff`, through a `HandoffInputs` port. This also covers a `new-change` target started between the effect's creation and its recording.
  - A failure is logged and does not undo the disposition.
  - The finding stays visible through `incomingFindings`.

### D9. Deferred read with live target state
- `listDeferredFindings(projectId)` uses one query for the handed-off findings and one call each to `ChangeFacts.ofProject` and `ShapingFacts.ofProject`.
- A row shows its target's current state. It is listed until its target is finished:
  - **Target change:** listed while not merged.
  - **Target Shaping:** listed while it is open. Once approved, the row lists the changes the Shaping created, until all of them are closed and at least one is merged.
- `handoff-lost` is set when:
  - the target change is abandoned, or
  - the target Shaping is declined, or
  - the Shaping was approved and all of its created changes are abandoned.
- No state is copied into the reviews store.

### D10. Clean, exit check and port adapters
- **No orphan across returns:** `nextPhase` moves one phase at a time, so after a return every phase id left behind is entered again before ship, and its exit check reports its open findings again. The Ship gate also reads `listFindings` (#46, #55).
- **Closed vs. clean:**
  - A finding is open until it has a disposition.
  - A round is clean when it is completed and all its findings are closed. A completed round with no finding is clean.
- **`PhaseExitCheck`** (source `reviews`): for the current phase id, in every iteration, reports:
  - every open finding (`open-finding`, subject: the finding)
  - every open round (`review-open`)
  - When the phase's checks include `review-clean`, it also reports:
    - `review-missing` when no whole-change round completed in the phase iteration
    - `review-stale` when the latest whole-change or persona round of any subject was opened at a sha other than the current head. Unit rounds are not checked against the head: a unit's later commits come back through its own receipts.
  - A phase with no round reports nothing unless it lists `review-clean`.
- **`ReviewFindings.ofPhase`:**
  - `ran`: whether any round exists in that phase id.
  - `findings`: all its findings, with `open` and the disposition kind, plus an open `round:<id>` entry for every round still running, so a gate never opens mid-review.
  - The phase id determines the review; the port's `review` argument is not used.
- **`UnitReviews.ofChange`:** for each unit:
  - `latestClean`: computed from the latest unit-subject round. It is false while that round is open or has an open finding.
  - `openFindings`: counts the open findings routed `reopen-unit` to the unit plus the open findings of its unit-subject rounds.

### D11. Review-round cap
- The cap is the pinned pack's `loops.review_rounds`, or 3. It is read through a `ReviewLimits` port, mirroring `PlanLimits`.
- Opening round N+1 when N rounds of the subject key have run since the last allowing answer:
  - raises a Stuck request through `ReviewRequests.raiseStuck` with key `<subject key>:<count>:<n>`; it returns the same id while that request is pending, and raises a new one (`n+1`) after a non-`continue` answer or a withdrawal
  - returns `review-rounds-exhausted` with the request id
- An answer `continue` restarts the budget. Any other answer keeps the subject blocked.
- Storage: `review_budget(subject_key, budget_from, attempt, stuck_request_id)`, mirroring units' `budgetFrom` and `stuckRequestId`. No key is probed.
- **Opening is also refused with:**
  - `round-open` while the previous round is open
  - `previous-round-open-findings` while it has open findings

### D12. Events and indexing
- A new domain event `reviews.changed` with payload `{ changeId, version }`.
  - It is published after every write that changes rounds or findings.
  - It feeds the `finding` item source, so decision evidence resolves and `read_item` works. Each finding row carries its own item `version`, raised only when its title or indexed text changes. The source upserts every finding at that version (a same-version upsert changes nothing), so unrelated writes do not stale an open decision request. The source cannot read the references tables.
  - It gives the UI a live signal.
- `review.finished` is published by `completeReview` with the ids from the round: `unitId` only for unit subjects, `persona` when set, and `findings` as the count recorded in the round.
- The catalog grows from 47 to 48 types.

### D14. Input limits and answer retries (added in apply, user-approved)
- The batch commands are the MCP-facing boundary: at most 100 items per call (`batch-too-large`), field length caps, and stricter path checks (no `\`, `//` or NUL). `closeFindings` gathers git evidence sequentially, so one call cannot fan out unbounded git processes.
- A failed answer application is retried up to 3 times and logged. If it still fails, the handler enqueues a `reviews.resume` outbox effect and wakes the dispatcher; its handler runs `resumeDecisions` (with the dispatcher's backoff), as does every app start, so a user's answer never waits for a restart.
- A deferred finding whose target is no longer known is listed as `handoff-lost` instead of being dropped.

### D13. Observability and composition
- Commands use `traced(tracer, "reviews.<command>", { change.id, ... })`.
- Reads use `tracer.span`.
- The composition root:
  - registers the `reviews` migrations
  - binds the service token and the three adapters in place of the stubs
  - adds the item source
  - registers the `reviews.follow-up` effect handler on the effects dispatcher
  - starts the lifecycle subscription and `resumeDecisions` at app start
- Every adapter that crosses reviews and the changes, requests or units services is resolved lazily from tokens, as `unitsExitCheck(r)` does: the exit check, `ReviewFindings`, `UnitReviews`, `IncomingFindings`, `FollowUpWork`, `FindingDecisions` and `ReviewRequests`. Otherwise requests → reviews → requests and changes → reviews → changes resolution cycles form.

## Risks / Trade-offs

- [A crash between creating the change or Shaping and recording the disposition] → the outbox effect retries, the creators are idempotent by key, and `resumeDecisions` recovers missed answers at start. The finding stays open, and keeps blocking, until it is recorded.
- [A handoff Input to a started target fails] → the disposition stands. `incomingFindings` and `listDeferredFindings` still show the finding. A warning is logged.
- [Path matching by prefix may miss a unit] → the finding routes to `fix-here`. Routing only proposes, so the agent can still record the fix under a unit.
- [A new catalog event (48 types)] → update `catalog.test.ts` and the samples in the same task.
- [`requiresNotes` on request options extends a public request contract] → it is optional and false by default, so existing callers are unaffected.
- [Review-round Stuck adds another Stuck source] → it uses the same request kind and answer `continue` as the unit budget. The UI needs no new kind.
