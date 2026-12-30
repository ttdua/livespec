## Why

A change, a request and a review each keep the id of the session that worked for them. When that session is replaced, the copies go stale: an answer waits on a dead session, `Interrupt` stops nothing, and a restart can leave a started change without a working agent. A hung agent also blocks its own replacement. Milestone M1 is accepted only when a restart between the idea and the approved spec loses no work. One rule, work belongs to a role and its current holder does it, removes the cause for all cases collected in #455.

## What Changes

**Who receives work**
- From: the session whose id was stored.
- To: the session that holds the role now; Inputs and open effort triggers of a replaced session move to it, late ones included.
- Impact: non-breaking for users. Package APIs change, see Impact.

**Main session of a change**
- From: the change stores a session id and counts generations beside the pool.
- To: the change records only that its main session was opened; the pool numbers generations. A new main session also gets the context and the current phase entry.
- Impact: stored changes stay readable; no data migration.

**App start**
- From: a main session that failed or could not be resumed stays dead until the user opens a new one; a Shaping waits for its delay and budget; a cut turn of a main, Shaping or scout session stays idle; sessions of closed subjects are resumed.
- To: each open change and Shaping whose session has ended gets one successor per start; every cut turn continues, except one the user interrupted; a session whose work is closed is closed.

**Hung agents**
- From: an agent that never starts or never answers holds its session, Stop and New session without end.
- To: a start or resume fails after 120 s; Stop and New session end the agent after 10 s.

**Requests**
- From: only the session that asked may revise and reply.
- To: the holder of its role may.

**Moved findings**
- From: the handoff Input is sent after the commit, and a failure is only logged.
- To: a retried outbox effect of class `signal` instead of `instruction`, sent only when the target's main session does not have the finding yet.

**Fix loop**
- From: round 5 may start below the highest effort when the session is busy; the implementer task has no size limit; a reviewer's successor can outlive its dispatch.
- To: round 5 waits until the session is quiet; the task holds at most 100,000 characters; such a successor is closed without a turn.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `session-pool`: adds the role holder, Inputs that follow it, closed work and the agent start limit; changes opening, main sessions, stop, resume, the source, ensuring and context of Shaping sessions, cut turns and the scope of the wait.
- `change-lifecycle`: the main session is addressed by its change (Main session, Interrupt, Abandon, Merge recorded, Phase entry Input, Status reasons); adds the main session at app start.
- `requests`: the holder of the asker's role counts as the asker (Revising a request, Discussion does not answer, Inputs reach the asker).
- `inputs`: a transfer can leave Inputs behind and carry a write (Unread Inputs move to a replacement session).
- `scout-results`: a result for open work is kept for the successor (Result delivery); a scout whose survey ended is closed at start, not resumed (Scout session closed after submit).
- `review-findings`: durable handoff (Incoming findings).
- `fix-loop`: Session, model and effort per round; Lost implementer session; Implementer task; Stopping builds; End of a review dispatch.
- `composition-root`: adds the open work wiring; the start passes run after the pool's recovery and the dialogs follow the holder (Timelines wiring, Shaping sessions wiring, Shaping sessions at start, Shaping session request, App container composition).

## Impact

- **Code:** `packages/session-pool`, `changes`, `inputs`, `requests`, `reviews`, `fix-loop`, `scouts`, `orchestrator`; `apps/web` composition, timelines and dev fixture.
- **Package APIs (breaking inside the monorepo):** `SessionPool.open` and `replace` take no generation; `MainSessions` of `@livespec/changes` takes the change id; `ChangeState` loses `mainSession` and `sessionGeneration`; `HandoffInputs` of `@livespec/reviews` and `ParentSessions` of `@livespec/scouts` change shape.
- **Database:** one new column on `sessions`, one dropped column on `fixloop_review`. No new dependency.
- **User interface:** no new control or text, so no new journey; the recorded journeys must replay unchanged.
- **Docs:** `docs/design/workbench/30-platform.md` §7 and `20-agents.md`.
- **Left to others:** #459 keeps a session that dies while the app runs; #463 keeps the durable close and the priority and paused copies.
