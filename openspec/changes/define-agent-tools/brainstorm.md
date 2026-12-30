## Design Summary

Issue #454, milestone M1. An agent can only ask; the user decides. A started change reaches the Define gate through livespec tools alone.

**Why now.** M1 is accepted when an idea reaches an approved spec with a real agent. Today the main agent has only the four read tools, and `get_status` answers `unavailable` for a change and for a Shaping. No real change can get past the start of `define`.

**Starting point.** The packet of #40 (2026-12-24) settled the tool rules. Its worktree is gone; it was recovered from the session log, except for some later scripted corrections. It was checked against the current code. "Changed from the packet of #40" lists what no longer holds.

### Goals

- The main agent writes the change document and the spec delta, asks questions, replies in a discussion, reports progress, acknowledges or hands back a message, and requests the Define gate.
- After Request changes, requesting the gate again opens the next round of the same gate.
- `get_status` answers for a change and for a Shaping.
- What the user approved cannot change afterwards without a new approval.

### Non-goals

- `next_phase`, `return_to_phase`, `write_plan`, the Plan gate: #457 (M2). In M1 a change stops at its approved Define gate.
- Unit, subagent, stuck and dependency tools: #458 (M2). Review and ship tools, and findings in `get_status`: #460 (M3).
- How the Shaping review and the Define gate are shown, and the notes of an approval: #456 (M1).
- Running every check a pack names: #468 (M5).

### Anti-goals

- A tool through which an agent answers or approves.
- A gate that is approved for a spec the user did not see.
- A lock on a spec item that nothing releases.

### Tools

| Tool | Role | Allowed |
|---|---|---|
| `write_change_document` | main | `specify` phase, gate not yet approved |
| `edit_spec_delta` | main | `specify` phase, gate not yet approved |
| `request_gate` | main | `specify` phase; the gate follows from the phase, the agent does not choose it |
| `ask_question` | main | every phase |
| `reply_to_request` (new) | main, Shaping | every phase; for a Shaping also while its brief is in review |
| `acknowledge_message`, `report_progress`, `hand_back_message` | main | every phase |

- A change that is not started or is closed refuses all of them. A paused change allows only the last two rows.
- The refusals and the allowed actions of `get_status` come from the same rules, for changes and for Shapings.

### Writing the spec

- The change document has four fields: problem, scope, out of scope and design. Each call writes only the fields it is given.
- `edit_spec_delta` takes 1 to N operations. Each is answered on its own; a refused one names its reason, for example the change that holds the lock.
- The phase, the open state and the missing approval are checked together with the write. An abandon or an approval at the same moment cannot slip in between.
- The document and the draft delta can be read as references, each with a version that rises with every edit. The gate cites both, so an approval of an older version is refused as `stale`. Drafts stay out of the search index, as `durable-docs` requires.

### Requesting the Define gate

- The application adds the change, its document and its spec delta as evidence. The agent adds the ask, why now, its claims and more references.
- When the gate is already open, the call revises it: after Request changes it opens the next round, before an answer it updates the current one.
- Refused with the reasons:
  - without a spec delta, because `change-lifecycle` requires no Define gate then;
  - without a problem and a scope, because the user could not judge the spec;
  - when the docs with the delta applied are invalid. The merge refuses the same docs, but only after everything was built;
  - when the gate of this iteration is already approved.

### Talking with the user

- **Reply.** The reply appears in the request's thread and changes nothing else.
- **Which request.** Today the agent receives only the text of a discussion message, so with two open requests it cannot tell which one is meant. The Input will name the request.
- **Acknowledge.** Only a message the user wrote counts. The context package and the phase entry are also instructions, and without this rule the agent would acknowledge those first.
- **Hand back.** Only a message attached to this change can be handed back, with a one-sentence reason.
- **Progress.** One line marked `progress`, `ready` or `blocked` on the timeline. The mark is information and moves nothing.

### Status

- **Change:** phase, derived status, open requests, units with their states, allowed actions, whether the gate is required and approved, and the references of its document and delta.
- **Shaping:** title, stage, whether the brief is in review, open requests, findings, scout surveys, allowed actions.
- A request that awaits a revision is listed with the user's notes. A session that replaced another one after the notes were read would otherwise not know what to change.

### Existing requirements this change alters

| Capability | Requirement | Alteration |
|---|---|---|
| `mcp-server` | Registration checks | a tool name is unique per role, not overall; both agents have `ask_question` with different rules |
| `mcp-server` | Status tool | the fields above |
| `mcp-tools-shaping` | Shaping agent tool set; Tools while the brief is in review | adds `reply_to_request` |
| `requests` | Discussion does not answer | the Input names its request; who may reply (decision 2) |
| `change-lifecycle` | Timeline | new rows for progress and document edits; the change document is added |
| `durable-docs` | Draft delta | a version per change; writes by an agent are guarded |
| `inputs` | Acknowledge an instruction | can be limited to messages of the user |
| `role-prompts` | Core livespec skills | names the reply tool; says what to do when a named tool is not available yet |

### Coverage of the merged issues

| Case | Result |
|---|---|
| #40 Refused outside the allowed phase kinds | covered for the tools of this change |
| #40 No answer or outcome parameter | the registry already refuses such a tool; a test registers the new ones |
| #40 Review tools, `submit_verdicts`, findings in `get_status` | belong to #460 |
| #40 comment from #46: no delta write on a closed change | covered, checked together with the write |
| #40 comments on `report_stuck`, subagents and findings closed `fixed` | belong to #458 and #460 |
| #337 Reply in a discussion | covered; a successor may reply since #455 |
| #337 A request of another subject is refused | covered |
| #339 `get_status` of a Shaping; a tool is listed exactly when allowed | covered |

### Changed from the packet of #40

| Packet | Now |
|---|---|
| The delta changes only in `specify`, so the gate always covers what is built | not enough: between the approval and leaving the phase the delta could still change (decision 1) |
| The check before the tool is enough for `edit_spec_delta` | an abandon in between would leave a lock forever; checked with the write |
| The application revises the gate, because the main session may have been replaced | not needed since #455: the successor counts as the asker |
| A `spec-index` document lists the item ids | not needed since #233: living items are found with `search_project`, and new ids come back from the edit |
| Streamed tool calls, structured failure details | only needed by the unit and phase tools; left to #457 and #458 |
| An approved lint exception has to move | avoided: the existing scenario schema is reused |

## Alternatives Considered

### Alternative A: Thin tools; each rule and record with its owner; guarded writes
- **Approach**: tools call services through ports, as the Shaping tools do. The document belongs to `changes`, the delta version to `durable-docs`. The guard runs in the transaction of the write.
- **Pros**: one owner per rule; the approval and the lock rules hold under every order of events; the M2 and M3 tools extend the same table of rules.
- **Cons**: touches several packages; needs two additive migrations.

### Alternative B: Same tools, with the state checked only before the call
- **Approach**: as the packet of #40 planned.
- **Pros**: smaller; no transaction across packages.
- **Cons**: an abandon or approval between check and write leaves a held lock or a changed approved spec. Both are rare and hard to notice.
- **Why not chosen**: it breaks the rule this milestone is about, and rule R2 of `30-platform.md` section 7.

### Alternative C: All 21 tools of #40 in one change
- **Approach**: carry out the old packet as written.
- **Pros**: the packet exists.
- **Cons**: most tools cannot be accepted in M1; a very large review.
- **Why not chosen**: the milestones split it on purpose.

## Agreed Approach

Alternative A, approved by the owner on 2026-12-30. It is the only one in which the approval keeps covering the spec.

## Key Decisions

Confirmed by the owner on 2026-12-30:

1. **An approved Define gate freezes the document and the delta for that iteration.** A later correction goes back to `define` through `return_to_phase` (#457) and needs a new approval, as the scope rule of `01-workflow.md` says. Until #457 is merged, an approved spec cannot be corrected. The alternative, letting an edit cancel the approval, would let an agent undo a decision of the user.
2. **Whoever receives a discussion may reply to it.** A Shaping review has no asker, so today nobody could reply when the user discusses it. The session that receives the message may reply; only the asker may revise, as before.
3. **The gate is refused for an invalid spec**, instead of finding out at the merge. The other checks a pack names stay with #468.
4. **Two additive migrations**: the change document, and the version of a change's delta.

Settled earlier and kept: tool names are unique per role (owner, 2026-12-23); the gate follows from the phase; a second `request_gate` revises the open gate.

## Open Questions

None that block this design. One finding belongs to #456, whose rule is that an approval covers what the user saw: an answer compares versions before its transaction starts, so an edit in that moment is missed. It is proposed as a case of #456, not fixed here.
