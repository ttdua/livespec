## Design Summary

Issue #457, milestone M2. Building starts only from a plan the user approved. A unit reference changes only when that unit changes.

**Why now.** M1 ends at an approved Define gate. The main agent has no tool to leave `define`, to write a plan or to ask for the Plan gate, and the request dialog has no view of a plan. #458 cannot build anything before this works.

**Starting point.** The packet of #40 settled the tool rules. Its worktree is gone; it was recovered from the session log and checked against the current code. "Changed from the packet of #40" lists what no longer holds.

### Broken today

Reproduced on 2027-01-01 on the wired app with SQLite, with temporary tests that were removed afterwards:

| Case | What happens |
|---|---|
| The plan is written again after the user approved it | the approval still counts, and the change enters `build` with a plan nobody approved |
| A plan with a coverage gap, or whose `Verify` is green on the base, is approved | the approval is stored, then `nextPhase` refuses |
| The change returns to `define` while its Plan gate is open | the old gate stays open and can still be approved |
| The plan is written again and unit `form` stays the same (#433) | the version of `form` rises |
| A return over the iterations cap names another Stuck request of the change | it counts as allowing |
| The user answers `stop` at the iterations cap and the agent returns again | the answer is `stuck-raised` with the request that is already answered, so the agent waits for nothing |
| The same plan is written again | the earlier base runs are reused and no event follows, so an agent that waits for one waits for ever |

Found by reading the code:

- With `planGate` `on-escalation`, nothing makes the gate required for a security or migration unit, although `10-user-and-web-ui.md` says so.
- When a dependency is merged, nobody tells the main agent of the change that waits for it.
- Resuming a change does not wake its main agent, which ended its turn when its tools were refused.

### Goals

- The main agent moves from `define` to `plan`, writes the plan and requests the Plan gate with livespec tools.
- The user reads the whole plan in the gate, corrects classifications, and approves or requests changes.
- What is built is the plan the user approved.
- A request about one unit is not disturbed by work on another.
- Every wait in this flow has somebody who acts next and a trigger that reaches them, also after a restart of the app.

### Non-goals

- Unit, subagent, amendment, stuck and dependency tools; the Stuck, Amendment and Scope decision views; the unit dialog: #458.
- Review tools, including an advisory plan review: #460. Escalation on a critical plan finding goes with them.
- A stuck unit that is rewritten after a return to `plan`: #392, in #458.
- Pack checks without code, and gates on `build` or `review` phases: #468.
- Comments on single units. The notes of the answer serve for that.

### Anti-goals

- An agent that can undo or outdate an approval.
- An approval after which the change still cannot leave `plan` because of the plan itself.
- A gate of an earlier iteration that waits for the user.
- An agent told to wait for something that will not come.

### Tools of the main agent

| Tool | Allowed | Answer |
|---|---|---|
| `write_plan` | `plan` phase, gate not approved | each unit with its build mode and who proposed it, and the coverage gaps |
| `request_gate` | now also in `plan`; the gate still follows from the phase | request id and round |
| `next_phase` | every phase, not while paused | the entered phase and iteration, or every failing condition with source, code, message and subject |
| `return_to_phase` | every phase, not while paused | the entered phase, or the Stuck request id when the iterations cap is reached |

- `next_phase` takes no target. `return_to_phase` takes an earlier phase, a reason and, after the cap, the Stuck request id.
- None takes an answer or an outcome. A move never approves anything.
- Refusals and the allowed actions of `get_status` keep coming from one table.

### Writing the plan

- `write_plan` writes the whole plan, as `units-and-evidence` already defines. An invalid plan is refused with every issue.
- The application runs each `Verify` on the base. The answer of `write_plan` holds the state of every run: ended with its result, running, or not started. Results known from an earlier plan are there at once.
- A run can take 10 minutes and the agent must not poll. Only when a run is still going does the answer say that a message follows. The agent then receives **one message when the last run of the current plan has ended**, with the result of each unit. A plan that was replaced meanwhile sends none.
- A run that did not start or could not run is tried again by writing the plan again or by requesting the gate.

### Requesting the Plan gate

- The application cites the change, the plan as a whole and its units. Citing the plan makes an added, dropped or reordered unit count as changed content.
- It is refused, with the reasons, while the plan fails a check its phase names. Size limits are the exception: the user may waive them, and the gate shows them.
- A base run that is missing or could not run is started again by the request; its answer says, as for `write_plan`, whether a message follows.
- Calling it again revises the open gate; after Request changes it opens the next round.

### When the gate is required

| `planGate` | Required when |
|---|---|
| `always` (default) | always |
| `on-escalation` | the plan exceeds a size limit, a unit is tagged `security-review`, a unit is tagged `data` (SQL files and migrations), or the gate was requested |

The gate says which of these applied. A plan without any of them leaves `plan` without the user, when every check passes.

### The approval

- In one transaction the application checks that the content is what the user saw and that no named check fails, applies the user's edits, and stores the answer.
- From then on the plan is frozen for that iteration: writing it and editing its classification are refused.
- An approved plan is not checked again when the change leaves `plan`: it passed in the transaction of the approval. Otherwise a check that fails later could not be repaired, because the plan is closed. Other exit conditions, such as dependencies, still hold.
- A later correction needs a new approval: an amendment in `build` (#458), or a return to an earlier phase.
- Leaving or returning from a phase withdraws its gate when it is still open, in the transaction of the move.

### Who acts next

Every place where the flow waits, and what ends the wait:

| Wait or refusal | Trigger | Acts next |
|---|---|---|
| Base runs are going | one message after the last run, also when runs were cut by a restart | the agent requests the gate or corrects a `Verify` |
| The gate is refused | the tool's answer, in the same turn | the agent corrects the plan, or asks with `ask_question` |
| The gate is open, or closed with Later | the board shows that the change waits for the user | the user |
| The content changed while the user reads | the dialog says so | the user reloads and answers |
| The plan can no longer be approved | the dialog says why | the user requests changes, which wakes the agent |
| Approved | the answer reaches the agent | the agent calls `next_phase` |
| Changes requested | the answer reaches the agent | the agent writes the plan and requests the gate again |
| `next_phase` is refused for a missing gate | the tool's answer | the agent requests the gate |
| `next_phase` is refused for an unmerged dependency | a message once the last one is merged | the agent calls `next_phase` |
| The iterations cap is reached | the Stuck request is open | the user answers, which wakes the agent |
| The change is paused | Resume sends a message | the agent continues |
| The user interrupted the agent | none, on purpose | the user writes a message |

The messages about base runs, dependencies and Resume are stored with what causes them, retried when they fail, and checked at app start. Each is sent once.

**At the iterations cap:**

- While the request is open, a return answers its id.
- After `continue`, the next return moves, whether or not it names the request. The answer the agent receives does not hold the id, and a successor session never saw it.
- After `stop`, naming that request is refused, and the agent goes on in the current phase. A return without an id opens a new request with the new reason.

### The gate in the web app

```text
Plan gate · add-rate-limit                          Plan (1)
! 9 units exceed the limit of 8

Units
  form   covers 2   Verify red on base   [low v]  [subagent v] by rules   > details
  api    covers 1   Verify red on base   [high v] [inline v]   by you     > details

Order      api -> form
Coverage   Per-IP cap   Over cap        form
                        Header missing  NOT COVERED
```

- **Units:** what each covers, its files, dependencies, `Verify`, and the output of its run on the base. Details open in place.
- **Graph:** the dependencies between units, when there are any.
- **Coverage:** every scenario the delta adds or changes, with the units covering it. A gap is marked with text as well as colour. Gaps appear when the pack does not name the coverage check, or when the plan changed after the request.
- **Edits:** difficulty, tags and build mode. Tags that follow from the files cannot be removed. Edits are kept in the draft and sent with the answer.

| Answer | Edits | Notes |
|---|---|---|
| Approve | stored with the plan; an edited build mode is marked as the user's; the agent is told what changed | the main agent |
| Request changes | sent to the main agent as requested changes | the main agent |

### Version of a unit

- It rises when the unit's contract, classification or dropped state changes.
- A receipt, a lock, a status or another unit does not move it. A receipt must not count: a finding located at a unit is closed `fixed` by a later version, and a new attempt alone proves no fix.
- Existing units start at their plan's current version, so no stored reference points to a later version than its unit, and a request read before the update can still be answered.

### Existing requirements this change alters

| Capability | Requirement | Alteration |
|---|---|---|
| `units-and-evidence` | Writing the plan; Unit classification | refused once the gate is approved |
| `units-and-evidence` | Unit reference items; Units changed event | a version per unit |
| `requests` | Answering a request; An answer is checked where it is stored | conditions and edits of a Plan gate |
| `requests` | Gate and Stuck queries for changes | only the request of the cap allows the return; a new one after `stop` |
| `units-and-evidence` | Plan checks | not repeated for an approved plan |
| `change-lifecycle` | Gates on phase exit; Phase gate read | escalation follows from the plan |
| `change-lifecycle` | Next phase; Return to an earlier phase | an open gate of the left phase is withdrawn |
| `change-lifecycle` | Change iterations cap | what a return answers after `continue` and after `stop` |
| `change-lifecycle` | Pause and Resume; Dependency block before build | a message to the main agent |
| `mcp-tools-change` | Main agent tool set; States that allow a main agent tool; Gate request tool; Drafts as references; Status of a change | the tools above and the plan as a reference |
| `ui-request-frame` | Define gate that cannot be approved | the same for a Plan gate |
| `role-prompts` | Core livespec skills | the frozen plan, the messages above and what to do after `stop` |

The view of the Plan gate becomes a new capability, `ui-review-plan`.

### Coverage of the merged issues

| Case | Result |
|---|---|
| #40 refused outside the allowed phase kinds; no answer or outcome | covered for the tools of this change |
| #40 review tools, `submit_verdicts`, findings in `get_status` | belong to #460 |
| #40 comments on subagents, `report_stuck` and findings closed `fixed` | belong to #458 and #460 |
| #54 coverage gaps are highlighted; edits are part of the answer | covered |
| #54 a unit chip opens the unit dialog | belongs to #458, which names the unit dialog |
| #54 journeys and the scenario and journey matrix | covered |
| #54 the `Session` button of a request opens the session | covered by a browser check; the criterion was not copied to #457 |
| #433 a receipt of U1 leaves U3 alone; an amendment of U3 makes the answer `stale`; one query | covered |
| #433 open questions: which facts count, and stored requests | settled in "Version of a unit" |

### Changed from the packet of #40

| Packet | Now |
|---|---|
| The gate cites only the units | it also cites the plan, or an added unit would go unseen |
| The application revises the gate | the calling session does; since #455 a successor counts as the asker |
| The state is checked before the call only | also in the transaction of the write, as in #454 |
| The iterations cap compares the given request | kept, and now reproduced as a defect |

## Alternatives Considered

### Alternative A: An approved plan is frozen and checked where the answer is stored
- **Approach**: the gate cites the plan; the approval checks content and plan checks in its transaction; after it, the plan is closed for the iteration.
- **Pros**: the rule holds under every order of events; same rule as the Define gate (#454, #456).
- **Cons**: touches `units`, `requests` and `changes`, and needs a migration; correcting an approved plan takes a return or an amendment.

### Alternative B: Writing the plan cancels its approval
- **Approach**: the plan stays open until the change leaves the phase.
- **Pros**: the agent corrects a plan without a return.
- **Cons**: an agent can undo a decision of the user.
- **Why not chosen**: the owner rejected the same for the Define gate in #454.

### Alternative C: Compare the plan version in `next_phase` only
- **Approach**: remember the approved version and refuse the move when it differs.
- **Pros**: the smallest change.
- **Cons**: the app shows "approved" for another plan, and a plan that cannot be built can still be approved.
- **Why not chosen**: it guards one exit instead of the approval.

## Agreed Approach

Alternative A, chosen by the owner on 2027-01-01. It is the only one in which an approval always means the plan that is built.

## Key Decisions

Confirmed by the owner on 2027-01-01:

1. The version of a unit counts its contract, classification and dropped state, not its receipts.
2. Edits on the gate are stored with an approval, and sent to the agent with Request changes.
3. Leaving or returning from a phase withdraws its open gate.
4. Only the Stuck request of the iterations cap allows a return over it.
5. `on-escalation` requires the gate for security and migration units. A critical plan finding follows in #460.
6. The agent is told when the base runs have ended.
7. The unit dialog stays in #458; the gate shows unit details in place.
8. The `Session` button gets a browser check.
9. One additive migration: a version per unit.
10. **No wait without a trigger.** The five places found on 2027-01-01 are closed here: base runs, `stop` at the cap, the approved plan that fails a check later, a merged dependency, and Resume.

Added while writing this document, to be confirmed at this review:

11. **The gate cannot be requested while a named check fails**, size limits excepted, so the user is not asked about a plan that cannot be built.
12. **Escalation uses the existing tags.** There is no tag `security` or `migration`; `security-review` and `data` stand for them. `data` also covers SQL files that are no migration, which asks the user rather too often than too seldom. `security-review` is never inferred from files, so it depends on the agent or the user setting it.
13. **After `continue`, a return needs no request id.** Otherwise a successor session could not use the user's answer.

### Waits that stay open after this change

| Case | Where |
|---|---|
| A change in `build` has no tools yet | #458 |
| A dependency is abandoned and the app cannot remove it from the change | added to #458 |
| The main agent dies while the app runs, or ends its turn with nothing to wait for | #459; the second was added |
| A refactoring unit whose `Verify` is green on the base | added to #468 |

## Open Questions

None.
