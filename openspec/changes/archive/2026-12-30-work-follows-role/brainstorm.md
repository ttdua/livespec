## Design Summary

Issue #455, milestone M1. Work belongs to a role on a subject, not to one session id. A session is only the current holder of the role. When it is replaced, its successor receives the unread Inputs and later answers, and has the same rights. A closed subject never gets a new session.

**Why now:** M1 is accepted when an idea reaches an approved spec with a real agent and a restart in between loses no work. Today several modules keep a session id of their own, and each goes stale in its own way when the session is replaced.

### The role

| Session | The role is identified by |
|---|---|
| main | the change |
| Shaping | the Shaping |
| implementer | the change, the unit and its current dispatch |
| reviewer, verifier, scout | the subject, the role and the task |

- The holder is the newest session of the role. While the subject is open, a holder that has ended keeps its unread Inputs, later ones included, until a successor takes them over. Once the subject is closed, nothing is delivered.
- One rule finds the holder. Changes, requests, reviews, the fix loop, the orchestrator and the dialogs all use it.
- An Input sent while the session is being replaced reaches the successor, once.
- Only the session pool numbers generations. A change records that its main session was opened, not which session it is.

### Goals

- Every case of #455 holds, as listed under "Coverage of the merged issues".
- A restart at any point between Start and the Define gate loses no Input, no answer and no request.

### Non-goals

- Telling the user that a role has no live holder, and other recovery from failing agents or stores: #459 (M2).
- Making the close of a change or Shaping durable, withdrawing requests durably, and the priority and paused copies on session rows: #463 (M3).
- New agent tools: #454 (M1) and #458 (M2).
- A limit on the length of a turn.

### Anti-goals

- An agent that keeps dying burns tokens without a bound.
- A slow but healthy agent is killed.
- An agent gets the same Input twice.

### Living requirements this change alters

| Capability | Requirement | Alteration |
|---|---|---|
| `session-pool` | Opening a session; Main sessions for changes | the pool numbers generations; the port works on the change's role; a new main session also gets the context and the current phase entry |
| `session-pool` | Resume after restart | an open change or Shaping whose holder has failed gets one successor per start; a closed subject's session is closed, not resumed |
| `session-pool` | Scope of the wait | a successor opened at app start inherits the wait; one the user opens still does not |
| `session-pool` | Continue after a cut turn | applies to every role; an interrupted main session keeps waiting |
| `session-pool` | Retry past the replacement limits | a start's retry also covers a failed resume |
| `session-pool` | Interrupt and stop | Stop and New session end within a bound |
| `change-lifecycle` | Main session, Interrupt, Abandon, Merge recorded, Phase entry Input | they address the holder, not a stored id |
| `requests` | Revising a request, Discussion does not answer, Inputs reach the asker | the holder of the asker's role counts as the asker |
| `inputs` | Unread Inputs move to a replacement session | the old task of an implementer stays behind |
| `scout-results` | Result delivery | a result for an open subject is kept for the successor, also when the holder was closed |
| `review-findings` | Incoming findings | the handoff is a retried effect, no longer only logged on failure |
| `fix-loop` | Implementer task; Session, model and effort per round; Lost implementer session; End of a review dispatch | bounded task, effort set once the session is quiet, successor of the unit's role, late successor closed |
| `composition-root` | Shaping sessions at start | covers a failed resume |

Unchanged on purpose: `change-lifecycle` "Pause and Resume" (pausing does not stop the main session).

### Coverage of the merged issues

| Issue | Result |
|---|---|
| #388 | Interrupt, phase entries, close and New session act on the holder. Its criterion says that pausing closes the successor "as it closes any main session"; pausing closes no main session, so it closes no successor either. |
| #315 | The successor receives the answer once and may revise and reply; other sessions are refused. An answer that arrives during the replacement is covered. Open effort triggers follow too; today only the phase and gate milestones do. |
| #305 | Stop and New session end within the bound. After Stop the session is `closed`, also when its process had to be killed. An interrupt alone never kills. |
| #328 | A start or resume without an answer fails at the limit and follows the existing failure path. |
| #327 | A failed resume opens the next session at once, once per start, past the budget and the failure cap. |
| #330 | Already solved by #442: the test read too early, and it now waits for both Inputs to be read. Nothing to build. The issue does not rule out a second cause (two failures were still missing the Input after 1.5 s more), so the record says so. |
| #342 | A cut turn continues; an idle or interrupted session gets nothing; two restarts without a turn add one Input. |
| #369 | A successor of an ended review dispatch is closed without a turn. The unused column `round_id` and the read `reviewsOfChange`, which only tests use, are removed. |
| #346 | The implementer task has a total budget. |
| #371 | Round 5 waits until the session is quiet, then raises the effort. A test asserts the round on `unit.attempt-finished`. |
| #422 | The handoff is stored with the disposition and retried. |

## Alternatives Considered

### Alternative A: Look the holder up when it is needed
- **Approach**: no module keeps the id of the current session; one rule finds the holder at the moment of use.
- **Pros**: no copy can go stale, whatever replaced the session; one rule to test; follows R8 of `30-platform.md` §7 (read the source, keep no copy).
- **Cons**: touches every module that uses the stored id now; stored changes need to stay readable.

### Alternative B: Update the stored ids when a session is replaced
- **Approach**: every module keeps its id and corrects it on a replacement event.
- **Pros**: smaller diff per module.
- **Cons**: a missed event leaves a stale id, which is the present defect; each new consumer needs its own correction.
- **Why not chosen**: it keeps the cause and breaks R7 and R8.

### Alternative C: Keep the session id across replacements
- **Approach**: a new agent process takes over the same session row.
- **Pros**: consumers do not change.
- **Cons**: loses the separate history, model, usage and end reason of each session; contradicts the specified states, in which `closed` and `failed` are final.
- **Why not chosen**: it rewrites the session model to avoid one lookup.

## Agreed Approach

Alternative A. It removes the cause for all cases at once.

For a main session whose resume fails, three behaviours were compared: open one successor per start, wait for the user, or replace at any time with a delay and a budget as for a Shaping. The user chose one successor per start: it meets the M1 acceptance and has a bound. The third belongs to #459.

## Key Decisions

Agreed with the user:

| Topic | Decision |
|---|---|
| Failed resume of a main session | one successor per start; when that one ends too, wait for the user |
| Limit on an agent's start or resume | 120 s, above the 60 s of `pi-acp` |
| Wait for the agent after Stop or New session | 10 s, then its process is killed |
| Both limits | constants, not app settings |
| Interrupt without an answer from the agent | nothing is killed; the user can Stop or open a new session |
| Implementer task | at most 100,000 characters |
| `fixloop_review.round_id` | dropped by a migration |

Changed or added after checking the merged issues against the code, for the user to confirm:

1. **An implementer's role is the unit in its current dispatch, not the task.** The agreed text said subject, role and task. The fix loop gives a replacement implementer a new task id, so an answer would still go to the dead session. The successor takes over unread notes and answers, but not the old task text, because it gets a task of its own. A new dispatch may have a new contract, so it takes over nothing.
2. **A closed subject's session is closed at start, not resumed.** #463 lists this too. The same check at the same place decides whether a successor may be opened, so it is done here, and #463 keeps the rest.
3. **The handoff of a finding checks what the target already received.** Making it an effect is not enough: a Start between the disposition and the effect would deliver the finding twice, or not at all. The effect sends it only when the context Input does not hold it, and waits while that Input is not there yet.
4. **Order of cuts in the implementer task:** oldest reports first, then newer reports, then the text of findings, then the failure output, and the requirements last. Each cut is stated in the task. It names no tool for the full reports, because agents have none yet (#458).

5. **A new main session gets the context and the current phase entry again.** The old session has usually read them already, so they do not move, and the successor would know nothing of the change. This holds for the automatic successor and for `New session`.
6. **The start looks for a failed holder, not only for a failed resume.** The app can stop between the failure and the storing of the successor, or the agent can die before the app stops. At each start, a started change whose main session has failed gets one successor. An agent that dies while the app runs still waits for the user (#459).
7. **An interrupt outlives an automatic replacement.** If the user interrupted the main session and its resume then fails, the successor also waits for a new instruction or answer. A session the user opens with `New session` starts at once, as today.

## Open Questions

None beyond the confirmation of the seven points above.
