## Design Summary

`review-findings` adds the review module of the workbench: review rounds at `HEAD`, findings submitted by reviewers, verifier verdicts, rebuttals, routing proposals, the `review-clean` check, the review-round cap and the dispositions that close every finding. Scope, out of scope, the approved decisions and the acceptance criteria come from issue ttdua/livespec#25 and are not reopened here.

**Intent.** The goal is **no orphan finding**. After a review or verify, the user should not have to ask the agent: which findings are still open, will they be resolved, when, by which change, is a new change or issue needed, and why a finding was not fixed here. Every finding should answer those questions when it is read.

**Settled by the issue (restated for reference, not re-decided):**
- Rounds run at `HEAD`. The subjects are always the whole change, plus personas chosen by tags. The pinned workflow pack decides which reviews run (spec, plan, unit, whole-change); the core adds none. Every review round that runs, in any phase, follows the same rules. A phase where no review ran has no findings and does not block. An advisory reviewer's verdict does not block, but its findings must still be closed.
- `submit_findings` takes 1 to N findings per call (severity, location, evidence, fix), any number of times. `complete_review` closes a round without a verdict. The application derives `review-clean` and emits `review.finished`.
- Routing proposes a disposition; it never closes a finding. A finding in a unit's files → unit reopened; needs a decision → question; out of scope → follow-up; lowered standards → critical.
- The dispositions are `fixed` (evidence; for code, a green `Verify` after the fix commit), `rejected` (a reason, plus the verification result when the agent verified), `moved-to-change` (an open change of the project), `new-change` (not started, `dependsOn` the current change or `followUpOf` when it is closed, with the finding in its context package) and `needs-shaping` (a Shaping with the finding as a source). Exactly one disposition per finding, for every severity.
- Round N+1 of a subject opens only when every finding of round N is closed. The review-round cap is 3. `review-clean` and the open-findings exit check count open findings of every severity, per phase. A `PhaseExitCheck` adapter serves `change-lifecycle`'s `nextPhase`. `listFindings(changeId)` returns every round and finding with its verdicts and rebuttals in one call.

**Added in this brainstorm (user-approved):**
1. **A reason on every non-`fixed` disposition.** `rejected`, `moved-to-change`, `new-change` and `needs-shaping` each require a non-empty `reason`: why the finding is not fixed in this change (out of scope, needs a user decision, cost outweighs benefit, and so on). This answers "why was it not resolved?"
2. **A project-wide read of handed-off findings.** `listDeferredFindings(projectId)` returns every finding handed to another change or a Shaping whose work is not finished. Each row shows the origin change, the finding, the reason, the target (change or Shaping) and the target's current state (status, phase and priority for a change; derived status for a Shaping). The state is read live from the target, never copied. This answers "is anything still pending, who owns it, and when?": the target's own status is the "when".
3. **Lost hand-offs are visible.** When the target change is abandoned or the target Shaping is declined, the row is flagged `handoff-lost` in that read so someone re-routes it. It does not reopen or block the origin change, which may already be merged.
4. **No forge write from this module.** A `new-change` or `needs-shaping` disposition carries the finding in the target's context or sources. Creating forge issues stays with the existing Shaping and triage flows.
5. **Who decides each disposition.**
   - **Agent alone, no user approval:** `fixed` (from the normal fix work, with evidence), `rejected` (a finding judged wrong after review, verification or rebuttal; the agent's call, as the issue settles), and `moved-to-change` (the agent found an open change of the project that handles the finding; it links it with a reason).
   - **User decides:** a valid finding that no open change handles. The agent opens a request about that finding with four options, each with its consequence: *fix in this change* (the finding goes back to the fix work: the related unit is reopened or a fix unit is added; it closes later as `fixed` with evidence), *new change* (`new-change`), *open a Shaping* (`needs-shaping`), *skip* (`rejected`, the user's own answer text is the reason). The application applies the answer; the agent never answers it.
   - While that request is unanswered, dismissed or withdrawn, the finding stays open and keeps blocking the phase exit and the next round, so it cannot be forgotten.
6. **`rejected` means a deliberate, complete skip.** It is never a step toward a new change or a Shaping; nothing is handed off.
7. **The decision request reuses the `scope-decision` kind** (user-approved). Its meaning already is "amend this change or open new work, with the cost of each". This change extends it so the main agent can open one about a finding, with the four options above; `REQUEST_KINDS` stays unchanged.
8. **A linked change sees its incoming findings.** A `moved-to-change` target does not get its context package edited (a started change refuses it); the finding is listed by an `incomingFindings(changeId)` read, and is delivered with the context package when that change starts.
9. **A main-agent tool to close findings is needed.** No planned tool closes findings or opens the decision request today (`mcp-tools-change` #40 lists `rebut_findings` only). This change provides the application commands; issue #40 is updated to add a batch tool (1 to N findings) for them.

**Corrects an existing spec.** The `requests` scenario "Gate shows findings with dispositions" names a `rebutted` disposition. Under the issue, a rebuttal is evidence attached to a finding, not one of the five dispositions. The delta of this change replaces `rebutted` with a valid disposition (for example `rejected`) in that scenario.

**Extends an existing spec.** Today only the orchestrator opens `scope-decision` requests (`request_scope_decision`, options `amend` and `new-change`). This change adds a finding-scoped `scope-decision` opened for a main session's change, with the four options above; the orchestrator's existing use is unchanged.

**Integrates with existing ports (already specified elsewhere):** `requests`' `ReviewFindings.ofPhase` (Define and Plan gates refuse open spec-review and plan-review findings), `units-and-evidence`' `UnitReviews.ofChange` (a unit is `done` only with a clean latest round and no open finding) and `change-lifecycle`'s `PhaseExitCheck`.

**Goals:** no orphan finding; the five questions answerable from data; the same closing rules in every phase where a review ran.
**Non-goals:** deciding which reviews run (the pack decides); posting findings to the PR; creating forge issues; the UI screens (`ui-review-ship` #55); the MCP tools wiring (`mcp-tools-change` #40); the fix loop itself (`fix-loop` #43).
**Anti-goals:** a finding closed with no trace of why or where it went; a hand-off whose target silently disappears; the main agent fixing code itself to close a finding.

## Alternatives Considered

### Alternative A: Dispositions as issued (reason only on `rejected`)
- **Approach**: Implement the five dispositions exactly as the issue words them; deferred findings are found by reading each change's `listFindings`.
- **Pros**: Smallest scope; no extra read.
- **Cons**: "Why not fixed here?" is unanswered for `moved-to-change`, `new-change` and `needs-shaping`. "What is still pending across the project?" needs one read per change. A target change that is abandoned leaves its finding orphaned with no signal.
- **Why not chosen**: Fails the stated goal: the user keeps asking the agent the same questions.

### Alternative B: Track hand-offs as their own state machine
- **Approach**: A hand-off record per finding with its own lifecycle (`pending`, `in-progress`, `resolved`, `lost`), updated from change and Shaping events.
- **Pros**: Hand-off history is explicit; cheap reads.
- **Cons**: Duplicates status that `change-lifecycle` and `shaping` already derive; event-driven copies can drift; more events to handle and test.
- **Why not chosen**: The target's own derived status already answers "when"; copying it adds drift for no new information.

### Alternative D: The agent creates new changes and Shapings without approval
- **Approach**: The agent records `new-change` or `needs-shaping` and the change or Shaping is created at once; the user controls it only through Start or abandon.
- **Pros**: No request; the finding closes at once.
- **Cons**: New work enters the project without the user deciding it; it bypasses the triage rule of `20-agents.md` (a new change is approved by the user).
- **Why not chosen**: The user wants to decide how unhandled valid findings are handled; linking to an existing change stays automatic.

### Alternative C: Reason on every non-`fixed` disposition plus a live project-wide read (chosen)
- **Approach**: Points 1 to 4 above: a required reason, `listDeferredFindings(projectId)` reading the target's state live, `handoff-lost` flagged in the read, no forge writes.
- **Pros**: Answers all five questions from data; no copied state; lost hand-offs are visible.
- **Cons**: One extra read and a dependency on the changes and Shapings reads through ports.
- **Why not chosen**: Chosen.

## Agreed Approach

Alternative C, with the user deciding through a `scope-decision` request when no open change handles a valid finding (instead of Alternative D). It keeps the issue's settled rules intact and adds only what closes the orphan gap: every disposition says why, every hand-off is listed with its owner's live state until that work finishes, and a lost hand-off shows up instead of disappearing. Reading the target's state live avoids the drift of Alternative B.

## Key Decisions

- Every non-`fixed` disposition requires a non-empty reason (user-approved).
- `listDeferredFindings(projectId)` lists handed-off findings whose target is not finished, with the target's live state (user-approved).
- A hand-off to an abandoned change or a declined Shaping is flagged `handoff-lost` in that read and does not block the origin change (user-approved).
- No forge issue is created by this module (user-approved).
- `fixed`, `rejected` and `moved-to-change` are recorded by the agent without approval; a valid finding with no handling change goes to the user through a `scope-decision` request with the four options fix here, new change, Shaping, skip (user-approved).
- `rejected` is a deliberate, complete skip, never a hand-off (user-approved).
- A linked change reads its incoming findings and receives them at Start, without editing its context package (my call: a started change refuses context edits).
- Issue #40 gets a batch tool for closing findings and opening the decision request (user-approved direction; the tool itself is built in #40).
- The `requests` scenario naming a `rebutted` disposition is corrected in this change's delta (my call: a rebuttal is evidence, not a disposition, per the issue).

## Open Questions

None.
