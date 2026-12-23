## Context

See `brainstorm.md` for the problem, the scope and the agreed approach. This document holds the technical decisions.

Today `runCommand` (`packages/requests/src/server/run-command.ts`) commits, publishes the events, then `runEffects` enqueues the planned Inputs. An Input with an effort trigger goes through `SessionPool.enqueue`, the others straight to the Input queue. `units` reacts to `request.answered` and `request.withdrawn` in `attachUnitsLifecycle`.

## Goals / Non-Goals

**Goals:**
- Follow R4, R7, R9 and R10a of §7 for both paths.
- Keep Input keys, classes, texts and triggers unchanged.
- An effect never waits for an agent.

**Non-Goals:**
- Replaying Inputs lost before the upgrade: no effect was stored for them.
- Ordering between Inputs of one request when one of them is retried.
- #306 and #315.
- A user journey: no scenario changes what the user sees or does.

## Decisions

### D1: One effect per planned Input
`writeOutcome` enqueues one `requests.input` effect per planned Input in the command's unit. Its idempotency key is the Input's own key (`request:<id>:answer`, `request:<id>:round:<n>`, `request:<id>:msg:<seq>`), already unique per Input. The payload holds the request id and the planned Input.

The recipient is resolved when the effect runs, not when it is stored: for a request without an asker, the main session may have been replaced meanwhile.

### D2: What the handler treats as done
| Outcome | Handler |
|---|---|
| Stored, or already stored under that key | done |
| Request gone, no session, or `session-not-found` | warning with ids and a code, done (R10a) |
| Any other refusal, a malformed payload, or a throwing port or read | throws, so the dispatcher retries and then reports `failed` |

Every error leaving the handler is a new one that carries a code only. The outbox stores its message and the settings page shows it, so it must not contain the answer's text.

### D3: The effect does not wait for the agent
`SessionPool.enqueue` awaits the delivery. When the session's turn runs, that is a steering request to the agent, and it has no timeout. The dispatcher runs one effect at a time, so a hung agent would stop the forge writes and follow-ups of every project.

`enqueue` gets a fourth parameter `{ delivery: "awaited" | "background" }`, default `awaited`. `requestInputsOf` passes `background`: the Input and its trigger are stored before the call returns, the delivery runs on. `scheduleDelivery` already logs its own failures and never rejects.

- *Making every caller not wait*: simpler API, but 8 of 757 pool and composition tests rely on the wait. It belongs to its own change.
- *A timeout on the agent request*: the subject of #305.

### D4: No delivery before a session is resumed
Effects run at start before the daemon sets the MCP origin, and only then does the pool resume its sessions. An `idle` row without an agent passed the state check, so the milestone's effort was decided and sent to nobody, and its trigger was stored `failed`. `scheduleDelivery` now returns when the pool does not watch the session (`core.live`). Resume and launch both watch the session and then schedule its delivery, so nothing is left behind.

*Starting the effects after the recovery* would couple every effect to the daemon's listening step.

### D5: `units` reads the stored outcome through a port
New port `RequestAnswers.outcomes(ids)`, bound to the requests repository on the store. It does not use `RequestsService.get`, which resolves evidence and findings on every read. `units` still does not import `@livespec/requests`.

`resumeAnswers` lists the requests `units` waits for (Stuck requests of units not dropped, then pending amendments), skips those whose change's stage is not `started` (R9), reads the outcomes in one call and applies each through the function the event handler uses. The stage check is new: the event handler does not have it, because an event arrives while its change is open. The existing guards make it idempotent: `decideContinue` compares the stored request id, and an amendment is applied only while pending.

### D6: One failing answer does not stop the others or the app
A failure to read one change or apply one answer is logged and the rest go on; a failing common read is logged and counts as one failure. If any failed, one `units.resume` effect is enqueued; its handler runs the same pass and throws while something still fails, so the outbox retries it with backoff. The event handler does the same after a failure instead of retrying in place. The commit listener wakes the dispatcher, so no wake call is needed.

### D7: Order at app start
Subscribe `units`, run `resumeAnswers`, then start the effects dispatcher, next to `startReviews`. A restarted budget is then stored before the answer Input replayed by the dispatcher can wake the agent.

## Risks / Trade-offs

- [In normal running the dispatcher wakes at commit, before the event handlers finish, so an agent could be told `continue` a moment before its budget restarts] → The handler takes a few local reads and one write; the agent needs a model turn first. If it still loses, `start` is refused with `unit-stuck` and works on the next call.
- [Effects run one at a time, so a slow forge call delays an answer] → Accepted in the brainstorm; effects are due immediately and run in order.
- [The asker can be replaced between the commit and the effect, or during its retries; the Input then waits on the closed session, without a warning] → The gap of #315, slightly wider than today; recorded there.
- [Until #306, a start can apply an old `continue` to a unit that is stuck again under the same request] → Noted on #306, which must cover it.
- [Applying a missed approval of an `add` amendment asks the build-mode decider, which delays the app start by up to its timeout] → Rare, and the advisor falls back to rules.
- [An answer that can never be applied adds one failed effect per app start, and every start retries the older ones, so the recovery pass repeats once per stored effect] → Visible in the failed effects list; the log names the request. Applying is idempotent, so the repeats cost time only.
- [One request row that cannot be read fails the whole outcomes read, so no missed answer is applied until it is repaired] → Needs a corrupt row; answers given while the app runs are not affected. Proposed follow-up: `isolate-unreadable-request-answers`.
- [Storing an Input's effort trigger can fail without a crash, and the Input can be delivered before the retry stores it; that effort decision is then skipped] → The answer still arrives. `ui-timelines` (#56) stores both in one transaction.
- [An Input without a trigger is stored but does not wake an idle session] → Unchanged; `ui-timelines` (#56) adds that for every producer.

## Migration Plan

No schema change. Rolling back leaves `requests.input` and `units.resume` effects without a handler; they end as `failed` and run after the next upgrade.
