## Context

`brainstorm.md` holds the agreed behaviour. This document says how it is built. Facts that shape it:

- Session ids are copied into `change.state`, `request.asker` and several facts types; the pool's recovery and the fix loop open successors none of them hear of.
- `packages/session-pool/src/server/reopen.ts` stores a successor and moves the Inputs in two transactions. An Input stored for the old session after the move stays there.
- A hung `deliver` holds two chains: the pool's per-session chain and the chain of `InputDelivery`. `transfer` waits for the second, so `replace` hangs before it stops anything.
- `effects` that throw three times in a row are marked `failed` (`packages/store/src/outbox/backoff.ts`), so an effect cannot be used to wait.

## Goals / Non-Goals

**Goals:** one place decides who holds a role; every stale or late address heals; one path opens a successor at start.

**Non-Goals:** see `brainstorm.md`. Also not covered: disposing the pool while a running agent hangs still waits for that agent, as today.

## Decisions

### D1. A stored role key names the role

`sessions.role_key` is `main` or `shaping` for those roles and the task id for the others. A session opened with `follows` inherits the key of the session it follows. The holder is the newest session with the same subject, role and key.

- An implementer's task id changes with each replacement, and a dispatch can reuse a session of an earlier one. An inherited key covers both; a stored dispatch number would be wrong for a reused session.
- The fix loop passes `follows` only for a session it used since `build.dispatchedAt`, so a new dispatch takes over nothing.
- "Newest" is insertion order: `listBySubject` breaks equal times by `rowid` instead of the random id.
- Rejected: a chain of `replaced_by` links. It needs a walk and a write on the old row.

`createRoleHolders(repo)` in `@livespec/session-pool/server` is the only lookup; the current main session of a change is asked through the `MainSessions` port, whose adapter uses it, so the fake main sessions of tests and fixtures need no stored row. It takes a repository, so it also works inside a caller's transaction. `SessionView.current` carries the answer to the dialogs.

### D2. Late Inputs are forwarded, not prevented

`gatherUnread(core, s)` moves the unread Inputs of every earlier session of the role of `s` to the holder, and starts over when the holder changed meanwhile. It runs:

1. after a successor was stored and its predecessors stopped;
2. in place of a delivery, for a session that no longer holds its role;
3. at recovery, before a holder is resumed or launched.

Case 2 closes the race between a producer's lookup and the replacement, and keeps a session that is about to be stopped from reading what its successor needs. Case 3 closes a crash between two steps. Gathering from all earlier sessions, not only the last, covers a successor that was itself replaced before it took over. Producers therefore need no lock. A session found superseded at recovery is closed; the fix loop ignores the end of a session that has a newer one for its task, as that is not a stop. The open effort triggers move in the transfer's own transaction, through an `inUnit` hook like the one of `enqueue`.

When the successor has another task id, an Input whose key names the old task id stays behind. This is a property of the Input, so case 3 decides the same as case 1. The loop's task, reminder and send-back keys already hold the task id; notes and answers do not.

### D3. The pool numbers generations

`open` for a main or Shaping role answers the holder when there is one, else stores generation 1. `replace(from)` stores the highest generation plus one; when `from` no longer holds the role it answers the holder. The unique index on subject, role and generation settles concurrent calls.

The `MainSessions` port names no session, so it needs two operations: `replace` for the user, and `replaceEnded` for the app start, which does nothing while the holder has not ended and lets the successor inherit the wait. Replacements of one change run on one chain. A `replace` joins a running `replace`, so a double click opens one session; it never joins a `replaceEnded`, whose successor may inherit the wait. `replaceEnded` after a `replace` finds a live holder and does nothing.

The port's `open` replaces a holder that has ended. This covers a stop of the app between storing the first session and recording it in the change, after which `mainSessionOpened` is still false.

`replace` stores the successor, stops every other live session of the role, forwards the Inputs, then queues the handoff. Stopping first frees the chain that `transfer` needs.

### D4. The change keeps a flag, not an id

`ChangeState` (started) gets `mainSessionOpened: boolean` in place of `mainSession` and `sessionGeneration`. Rows are JSON: an old row reads as opened when it has a `mainSession`. The `MainSessions` port is keyed by change id, and `current(changeId)` answers the holder.

### D5. Briefing a main session is one idempotent step

`briefMainSession` gives the holder the context, then the current phase entry, then any incoming finding it lacks. Start, `ensureMainSession`, `New session` and the start pass all use it.

- It asks the port about each key (`held`, `earlier` or `none`). Held by the holder in any state, or unread by an earlier session, → nothing is sent. A key counts with and without a session id after it.
- The first session keeps today's keys. When that key belongs to an earlier session, the Input gets `:<session id>` appended and the class `signal`.
- **Why `signal`:** a `signal` wakes an idle session but does not end the wait after an interrupt. An automatic successor inherits the wait (`hold_after`; Input positions are global, so the value stays valid), and its briefing must not end it. The replacement handoff and the handoff of a moved finding become `signal`s for the same reason: only the user's messages end a wait. Rejected: raising the wait past the briefing, which could swallow an instruction the user sends at that moment.

### D6. One start pass opens successors

Recovery itself no longer replaces main and Shaping sessions; it fails those left `starting`, as it does with a failed resume. After `pool.recovered()` two passes run once:

- `continueMainSession` for every started change: opens a missing session, replaces an ended one, briefs a live one.
- `ensure(retry)` for every active Shaping, as today but after the recovery. The `session.ended` handler ignores Shaping sessions that end before the pass starts, so no delay is armed and no limit is logged for them.

This gives at most one successor per role and start, on one path that also covers a crash between the failure and the successor. Phase entries are enqueued with `background` delivery, so one hung agent does not hold the pass; the same goes for the Inputs of a Shaping session, whose chain `close` needs.

Subagents keep today's successor, because the listeners of `session.ended` in the fix loop and scouts rely on finding it.

### D7. The pool asks whether work is open

`SessionPoolDeps.openWork(session)` answers whether the subject is open (a started change, an active Shaping) and the task has not ended (a review dispatch or survey that is stored and no longer active). An unknown task counts as open, because a scout session is opened before its survey is stored. The pool asks when it opens, replaces, launches and recovers.

The check before a launch follows the insert. So either it sees the ended dispatch, or `closeReview` sees the stored session; none can slip between them.

### D8. Bounds

- **Start limit, 120 s:** `openAgent` races the start with `PoolTimers`. At the limit it closes the port session, which kills the process, and the start takes the existing failure path. A late success is closed. The time the pool itself spends before it asks the agent does not count.
- A step that already runs on a session's chain (a launch, a recovery) ends the session there. It must not call `stopSession`, which would wait for the chain it is on.
- **Stop bound, 10 s:** `stopSession` runs on the chain as today. If it has not got the chain within the bound, it marks the session as closing and closes the port session from outside. The adapter then closes the connection, which rejects the pending request and frees both chains; this was checked against the ACP SDK in use with a throwaway test. The mark keeps the exit from being stored as a failure, so the session ends `closed`.

Both are constants beside their code.

### D9. The holder counts as the asker

`request.asker` stays the session that asked, as history. `revise` and `reply` read the holder of the asker's role before the unit and hand it to the pure decision, which compares it with the caller. An asker the pool does not know holds its own role, so requests of fixtures and tests behave as today.

### D10. A moved finding is delivered from both sides

The disposition's unit stores the effect `reviews.handoff` with key `finding:<id>:handoff`. Its handler looks at the target:

| Target | Effect |
|---|---|
| gone, closed or not started | done; a later Start reads the finding |
| started, its session has no context yet | done; the briefing checks after storing the context |
| context or a handoff holds the finding | done |
| context without the finding | enqueue the handoff |

The briefing's last step runs the same check for every incoming finding. Whichever comes second sees the other's write, so the finding is neither lost nor sent twice, and nothing waits by failing. This replaces the waiting effect named in `brainstorm.md`, with the same outcome. A context "holds" a finding when it has the finding's line of the `Incoming findings` section, `(from change <origin>, <finding id>):`; a mere mention of the id elsewhere does not count. A new context leaves out findings whose handoff the session already holds.

### D11. Round 5 waits on the turn end

`session-busy` from `setFixRoundEffort` makes the step answer `wait`. A session is busy while it runs a turn or is being launched. The turn end already asks for the next step; the loop also subscribes to `session.created` for the launch. A request that arrives during a step runs it again, so no wake-up is missed. Any other refusal is logged and the round goes on.

### D12. The task is cut by measured length

`fitTask` renders the packet, and while it is longer than 100,000 characters it applies the next cut: drop reports from the oldest; shorten findings to the largest common length that fits; keep the tail of the failure output; drop the phase sections; then files, `Verify` command and requirements; last, leave out the last findings and count them, when their titles and locations alone do not fit. Measuring the rendered text includes the escaping of data blocks. A `Left out` fact states each cut.

## Risks / Trade-offs

- [Unread Inputs keep their queue order, so a successor can get an older answer before its context] → both reach it within one turn when the agent supports steering; the same holds for Shaping sessions today.
- [Upgrading: a live main session that was a replacement never got the context, so the first start sends it once] → harmless, and it repairs the gap.
- [The start passes wait for the pool's recovery, which waits for the MCP origin] → no session could launch earlier anyway.
- [One silent agent at the start delays the start passes by up to 120 s] → the same wait the fix loop has today; Inputs are kept meanwhile.
- [`openWork` reads four tables at each launch] → primary key or indexed reads on the local store.
- [A stop of the app between a replacement and its `session-replaced` row loses the row] → the session itself is kept and listed; only the timeline lacks the entry.
- [Breaking ports touch many tests] → the port changes are confined to groups 4 and 6 of `tasks.md`; shared test helpers absorb most of it.

## Migration Plan

`202701090000_sessions_role_key` adds and fills the column; `202701090001_fixloop_drop_review_round` drops `round_id`. Both run at start. A downgrade needs the backup of the data directory: an older version cannot read a change started after the upgrade.

## Open Questions

None.
