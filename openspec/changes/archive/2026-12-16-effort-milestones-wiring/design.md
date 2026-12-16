## Context

Approach, alternatives and owner decisions are in `brainstorm.md` (Alternative C: producers pass the milestone through their own ports). This file records the technical shape only.

Current state found in the code:

- `SessionPool.enqueue(session, input, trigger?)` (`packages/session-pool/src/server/enqueue.ts`) stores the Input through the queue (idempotent on `idempotencyKey`), saves the trigger with `onConflict doNothing`, then schedules delivery. It refuses `session-not-found` for a session the pool does not know.
- `@livespec/changes` sends Inputs through `InputSink.enqueue({ projectId, sessionId, key, text })`, bound by `inputSinkOf(InputQueue)` in `apps/web/.../changes-adapters.ts`. Only Start uses it (context package). `nextPhase` and `returnToPhase` (`server/phases.ts`) send nothing.
- `@livespec/requests` plans Inputs in the domain (`PlannedInput { class, key, text }` in `answer.ts`, `rounds.ts`, `thread.ts`) and sends them after commit in `server/effects.ts` through `RequestInputs`, bound by `requestInputsOf(InputQueue)`.
- `@livespec/changes` may depend at runtime only on `contracts`, `store` and `kysely` (`change-lifecycle` › *Changes package*), so it cannot render a phase entry itself (`renderPhaseEntry` lives in `@livespec/prompts`, pack phases in `@livespec/packs`).

## Goals / Non-Goals

**Goals:**
- Every phase entry of a running change, after Start, reaches its main session through the pool as the rendered phase entry message with the trigger `phase`.
- Gate answers and gate change requests carry `gate`; Stuck and scope-decision answers carry `answer`; each through the pool.
- A repeated delivery of the same milestone makes no second effort request.

**Non-Goals:**
- New trigger kinds, batching, or the decider request format (#160, merged).
- The work brief in the re-decision request (#171 follow-up).
- MCP tools that call `next_phase` (#40), and retries of a failed post-commit enqueue beyond `ensureMainSession`.
- Phase entries for subagent sessions (task packets carry their own phase context).

## Decisions

### D1. Triggers are planned by the domain that owns the Input
`requests` adds an optional `trigger?: { kind: "gate" | "answer"; id: string }` to `PlannedInput`, set in `decideAnswer` and `decideRequestChanges`; the domain picks the kind from the request kind (`GATE_KIND_LIST` → `gate`; `stuck`, `scope-decision` → `answer`; other kinds and discussion messages → none). `changes` builds the `phase` trigger in its server layer next to the phase entry Input. Alternative B (the pool subscribes to events) is rejected in the brainstorm.

### D2. Trigger ids and Input keys
| Input | Input key | Trigger |
|---|---|---|
| Phase entry | `change:<changeId>:phase:<phaseId>:<iteration>` | `phase`, id = the key |
| Phase entry at the Start position (Start or `ensureMainSession` before any move) | same key | none |
| Gate answer | `request:<id>:answer` (unchanged) | `gate`, id `request:<id>:round:<round>` |
| Gate Request changes | `request:<id>:round:<round>` (unchanged) | `gate`, id `request:<id>:round:<round>` |
| Stuck / scope-decision answer | `request:<id>:answer` (unchanged) | `answer`, id `request:<id>:answer` |

An approve and a Request changes of one round are mutually exclusive, so the gate id per request and round is unique. Phase position (phase id, iteration) is unique per change, so the phase trigger id is stable per transition: a repeated enqueue returns the stored Input, the trigger insert is a no-op, and the pool's milestone dedupe key (`session:<id>:milestone:<trigger id>`) asks once.

### D3. `PhaseEntries` port renders, `changes` sends
`@livespec/changes` gets a port `PhaseEntries.render({ change, phase: PhasePosition, returnedFrom?: { phaseId, reason } }): Async<string, "unavailable">`. A new server module `phase-entry.ts` delivers it after commit: `render`, then `InputSink.enqueue` with the key of D2 and, except at Start, the `phase` trigger. `nextPhase` calls it with the change's new position; `returnToPhase` calls it only on outcome `moved`, with `returnedFrom` = the phase before the return and the request reason. `stuck-raised` and `recordMerge` send nothing. The port keeps `changes` free of `prompts`/`packs`; the domain stays unchanged (it already returns the new position).

### D4. Start delivers context, then the current phase entry
`openAndDeliver` (`server/start.ts`) enqueues the context Input, then the phase entry of the change's current position, without a return. The trigger is omitted at the Start position and is `phase` otherwise. `start()` is always at the Start position; `ensureMainSession` is at it when the timeline has one `phase-entered` row and no `phase-returned` row (the change never moved), so no flow read is added: when `ensureMainSession` opens the session after the change moved on, the agent gets the current phase, not a stale first one (the skipped moves were logged by D5). Both keys are idempotent, so `ensureMainSession` retries whichever step failed. A failed render or enqueue here yields `session-unavailable` exactly as a failed context enqueue does today.

### D5. Post-commit failures never refuse the command
For `nextPhase`, `returnToPhase` and the request commands, a failed render or enqueue is logged with ids and the code only (`logPortFailure` / the existing request warnings) and the command result is unchanged. A change without a main session skips the phase entry with a warning, as requests already do.

### D6. Composition: Inputs with a trigger go through the pool
`inputSinkOf` and `requestInputsOf` take the `InputQueue` and a lazy `Pick<SessionPool, "enqueue">` getter. An Input with a trigger goes through `SessionPool.enqueue(session, input, trigger)`; an Input without one keeps today's path straight into the Input queue. The pool is resolved inside the call (`() => r.resolve(SessionPoolToken)`), as `poolMainSessionsOf` already does, so no resolution cycle is added. Considered: send every Input through the pool. Rejected for now: `SessionPool.enqueue` refuses a session the pool does not know (`session-not-found`), and existing composition tests and the fake main sessions use such ids; trigger-less Inputs gain nothing from the switch. A pool refusal of a milestone Input is logged like any enqueue failure (D5).

### D7. Phase entry adapter in `apps/web`
`phaseEntriesOf({ packs: PackRepository, materialiser, codec })` in a new `composition/phase-entries.ts`:
1. reads the pinned version (`state.pin.versionId`) and its manifest phase; missing → `unavailable`;
2. lists the phase's `main` skills (required, then optional, by name from `version.skills`), materialises each (`materialiser.ensure` with `contentHash(files, codec)`, as `coreSkillPaths` does) for an absolute path;
3. resolves `packRepo` from the pack source: bundled → `addyosmani/agent-skills`; git (https or ssh) → the last two segments of the URL split on `/` or `:`, without `.git`; folder, or a git URL that does not give two segments → `local/<pack name>`; every character outside `[A-Za-z0-9._-]` in a segment becomes `-`, so the result always passes the renderer's `owner/repo` check (assumption: folder packs have no `owner/repo`);
4. calls `renderPhaseEntry` with role `main`; a render issue → `unavailable`.

## Risks / Trade-offs

- [A phase entry enqueue fails after the move commits, so the agent misses its guidance and the milestone] → logged with ids and code; the change is not refused (anti-goal). The key stays idempotent so a later retry is safe. No automatic retry in this change.
- [Every Input with a trigger now needs a pool session; one to a session the pool does not know fails with `session-not-found`] → every recipient of a milestone is pool-opened in production; the failure is logged like `invalid-input` today.
- [Materialising pack skills on every phase entry costs disk I/O] → `ensure` returns the existing folder when the content is already there.
- [A Stuck answer and the return it allows are two milestones] → they happen at two different moments (the user's answer, then the agent's `returnToPhase`); one effort request each is intended.
- [Folder pack repo name `local/<name>` is invented] → recorded as an assumption; only affects the skill labels in the message.
