## Design Summary

**Intent.** An agent that keeps exiting must not burn tokens without end (#219). Today a Shaping session that fails or exits while its Shaping is active is replaced at once. The failure cap counts only failures without a finished turn, so an agent that finishes one turn and then exits is replaced every time, and each replacement runs a new turn and takes a slot.

**Behaviour the owner sees.**

| Situation | Result |
|---|---|
| Session fails or exits, budget left | Replaced after a delay: 10 s for the first replacement in the window, 30 s for the second, 90 s for every later one, counted from the end of the previous session |
| 5 replacements already in the last 30 minutes | No replacement and none scheduled; one `error` log per refused attempt, with the Shaping id, the count and the window |
| 20 replacements already in the last 24 hours | The same: no replacement, none scheduled, one `error` log |
| Window has passed after a stop | Nothing opens by itself; the next added source opens a session |
| Source added while a replacement is waiting | The delay stands; the source reaches the next session |
| Source added while the budget is spent | No session opens; the source stays with the Shaping and reaches the next session |
| App start, no live session stored | One try at once, past the delay, the budget and the failure cap |
| App start, a session was idle or running when the app stopped | That session is resumed; if this fails, its replacement follows the normal rules |
| App start, a session was still starting when the app stopped | The pool fails it and opens its successor at once, past every limit, as before this change; the successor counts toward the budget |
| Shaping approved or declined, or app stopped, while a replacement is waiting | The waiting replacement is cancelled |

An agent whose sessions each last less than about five minutes thus stops after five replacements, about five minutes of waiting in total. One that lasts between about five and 70 minutes slips past that limit, because its oldest replacement leaves the 30 minutes first; the daily limit stops it after 20 replacements.

**Goals.** A hard stop for a session that keeps exiting, soon or after minutes of work; room for a short outage to pass; the count survives a restart.

**Non-goals.** The manual "open a new session" action (#56); main sessions of changes, which have no automatic replacement; a UI notice that the budget is spent.

**Anti-goals.** Reopening on a timer once the budget is spent; losing a source because no session was open; a second live session for one Shaping.

**Existing requirements involved.**

- `session-pool` › *Ensuring a Shaping session*: **altered**. It opens the next generation at once today; a replacement now also needs budget and an elapsed delay.
- `session-pool` › *Shaping session failure cap*: the cap of 3 and its count are unchanged. A retry now passes the delay and the budget as well as the cap.
- `session-pool` › *Later sources of a Shaping session*, *Shaping session context*: unchanged; they already deliver to the next session what an earlier one did not get.
- `composition-root` › *Shaping sessions wiring*: **altered**. Disposing also cancels waiting replacements, and an exited session is replaced after the delay.
- `composition-root` › *Shaping sessions at start*: unchanged; it already ensures with a retry.

## Alternatives Considered

### Alternative A: Reopen by itself when the window passes
- **Approach**: once the budget is spent, schedule the next replacement for when the window allows it.
- **Pros**: recovers from a long outage without anyone acting.
- **Cons**: a permanently broken agent still gets up to 20 replacements every day, without end.
- **Why not chosen**: it slows the token burn but does not end it, which is the goal of #219.

### Alternative B: Count replacements in memory
- **Approach**: keep a counter per Shaping in the running app.
- **Pros**: simple; counts exactly the automatic replacements.
- **Cons**: every restart gives a full new budget.
- **Why not chosen**: the bound would not hold across restarts.

### Alternative C: Store whether each session was opened automatically
- **Approach**: mark each session with why it was opened and count only automatic ones.
- **Pros**: the most exact count.
- **Cons**: a database migration for a distinction that matters only for the single try at app start.
- **Why not chosen**: the cost is not justified while nothing else opens replacements.

### Alternative D: Count the stored sessions
- **Approach**: count the Shaping's replacement sessions opened in the last 30 minutes and in the last 24 hours.
- **Pros**: no migration; survives restarts; one source of truth.
- **Cons**: the try at app start uses up budget too.
- **Why not chosen**: chosen, see below.

## Agreed Approach

Alternative D with a hard stop, rejecting A: the Shaping's stored sessions give the count, and a spent budget waits for a new source or an app start. It bounds the cost across restarts and matches how the failure cap already behaves. The owner approved this in the brainstorm (2026-12-23).

## Key Decisions

1. Budget: at most 5 replacements in the last 30 minutes and at most 20 in the last 24 hours, whatever their turns. The daily limit was added on 2026-12-23, after the arithmetic showed that the first limit alone never stops an agent that works five minutes or more. The first session of a Shaping is not a replacement.
2. Delay: 10 s, 30 s, then 90 s, measured from the end of the previous session. A delay that has already elapsed adds no wait.
3. A spent budget schedules nothing. Only an added source (once both limits allow it) or an app start opens a session again.
4. An added source bypasses neither the delay nor the budget.
5. An app start gives a Shaping without a live stored session one immediate try past every limit; the session it opens counts toward the budget.
6. Approve, decline and app stop cancel a waiting replacement.
7. The failure cap of 3 stays as it is, beside the budget.

**Accepted limits.**

- An agent that works about 70 minutes or more before each exit never reaches 20 replacements in 24 hours, so it is replaced without end, at no more than 20 a day.
- A Shaping whose sessions really exit 20 times in a day for passing reasons also stops, until a source is added once the limit allows it or the app starts.
- An outage longer than the budget lasts needs a new source, an app start or, later, the manual action (#56).
- The owner learns of a spent budget only from the log.
- Restarting the app repeatedly gives one try per start.
- When the app stopped with a live session and resuming it fails at the next start, the immediate try does not apply: the replacement waits for its delay, and none opens if the budget is spent or the failure cap is reached. Found in the whole-branch review and accepted by the owner on 2026-12-23; tracked in #327.

## Open Questions

- None.
