## Design Summary

Close the scout loop (issue #196). A scout records its findings while it works and closes its survey with a summary and open points. The session that dispatched it then receives exactly one Input with the result, and the scout session is closed. The survey is the unit of work. It is opened when a scout is dispatched, records which session dispatched it, and keeps its findings across restarts and session successors.

Scope, out of scope and acceptance criteria are those of issue #196:
- `record_scout_findings` and `submit_scout_result` for role `scout`, bound to the scout's subject (a Shaping or a change).
- Findings and results are stored per survey and readable by the parent and the timelines.
- One idempotent Input reaches the dispatching session.
- The tools move out of `mcp-tools-change` (#40).

Not in scope: implementer, reviewer and verifier tools (#40), and the UI (#56).

### Survey lifecycle

| State | Entered when | Allowed | Dispatching side receives |
|---|---|---|---|
| `open` | the scout is dispatched (the dispatching session is recorded here) | `record_scout_findings`, `submit_scout_result` | nothing |
| `submitted` | `submit_scout_result` | nothing; further findings and a second submit are refused | one Input: summary, open points, a reference to the recorded findings |
| `abandoned` | the scout session ends (`closed` or `failed`) with no successor while the survey is `open` | nothing | one Input: the scout stopped without a result, with a reference to the findings recorded so far |

- `submitted` and `abandoned` are terminal. Each survey delivers at most one result Input.
- Restart, resume and successor sessions keep the survey `open` with its findings unchanged, so the scout continues and can still submit. Nothing is reset (owner decision).
- A scout session resumed while its survey is already `submitted` (a crash between the submit and the close) is closed, and no second Input is sent.

## Alternatives Considered

### Alternative A: Parent field on the pool session
- **Approach**: Add the dispatching session id to the `sessions` row of the session pool. Store findings and the result by scout session id.
- **Pros**: The parent is visible next to the session.
- **Cons**: Changes the session-pool schema for one role. A successor session gets a new id, so findings would be split across sessions or the field copied on every reopen. The pool would own scout business state.
- **Why not chosen**: Survey state belongs to a survey, not to a transport session, and the pool should stay unaware of scout rules.

### Alternative B: Derive the parent from the task id
- **Approach**: Encode the dispatching session in the scout's `taskId` and parse it back on submit.
- **Pros**: No new storage for the parent.
- **Cons**: Turns an opaque id into a data format. The text has to be parsed, and it cannot carry state (open, submitted, abandoned).
- **Why not chosen**: Fragile, and it still needs a store for findings and the result.

### Alternative C: Shaping scout findings become Shaping findings
- **Approach**: `record_scout_findings` on a Shaping scout writes into the Shaping's findings.
- **Pros**: One list of findings per Shaping.
- **Cons**: The shapes differ: Shaping findings are checked claims with a status, tied to a review round, while scout findings are files and evidence. Scouts would write into another aggregate, and the Shaping agent would lose its judgement over what counts as a checked claim.
- **Why not chosen**: Keeping them separate keeps each aggregate's rules in one place. The Shaping agent reads the scout's findings by reference and records the claims it accepts.

## Agreed Approach

A survey aggregate in its own module, keyed by the scout's task id. Successor sessions keep the task id, so the survey survives a session failure or a restart. The survey is opened at dispatch with the dispatching session, the subject and the scout session. The scout tools write to it. A terminal transition (submit, or the scout ending without a successor) enqueues one result Input for the parent, with an idempotency key per survey. A submit also closes the scout session.

The Input goes to the dispatching session or its live replacement: the latest live session of the same role on the same subject, so a replaced parent generation still receives it. When the subject is closed (Shaping approved or declined) or has no live session of that role, the result is only stored.

## Key Decisions

- **Dispatching session storage**: on the survey, recorded at dispatch. Not on the pool session, and not derived from the task id.
- **Replaced parent**: deliver to the parent's live replacement (same role, same subject). If the subject is closed, store the result without an Input.
- **Shaping scout findings**: stay separate from Shaping findings. The Shaping agent reads them by reference.
- **Restart behaviour (owner decision)**: findings are kept. Resume and successors keep the survey `open`, and the scout continues.
- **`abandoned` state (owner decision)**: a scout that ends without a successor while its survey is `open` gives its parent one "stopped without a result" Input, so the parent is never left waiting.
- **No cap on open scouts (owner decision)**: `dispatch_subagent` keeps no per-subject cap. Pool slots bound running sessions.
- **Changed specified behaviour**: `mcp-tools-shaping` › *Scout dispatch tool* also opens the survey with the dispatching session. The scout tools leave the scope of #40, which builds on this change.

## Open Questions

- None for the owner. The storage layout, the result Input's class and text, the reference format of the findings, and how the survey learns that a scout session ended are left to the design.
