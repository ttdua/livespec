# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `session-pool`
**Iteration**: `2`
**Applied at**: `2026-12-13 13:05 UTC`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task and final reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.session-pool`
- **Worktree branch**: `session-pool`
- **Feature branch**: `change/session-pool`
- **Base branch**: `main`

---

## Commits

- **Range**: `8e326d9..<receipt commit>` (iteration 1: implementation `8e326d9..a51b3d6`, incl. lane merges `0e424b0` (Task 4) and `dcd2ca9` (Task 5), receipts `af94329`, `b6e6bfc`; iteration 2: verify-warning fixes `a3af120..6d80b48`, then this receipt)
- **Count**: see `git log --oneline 8e326d9..HEAD`

---

## Tasks

- **Completed**: `30 of 30` checkboxes in tasks.md flipped to `- [x]` (29 planned + 6.8 added for the owner decisions)
- **Remaining**: none

---

## Contract deviations

Owner decisions during apply (2026-12-13, approved by the user in chat; spec, design, plan and `docs/design/workbench/20-agents.md` updated in `d9f2e3d`, `740f94d`):
- Public: `OpenSessionRequest.userModel` / `userEffort` removed (model and effort come only from the decider list or its rules fallback); `OpenSessionRequest.priority?` added; spec "Session decision" no longer has a user override.
- Schema: `sessions.decision_id`, `sessions.pack`, `sessions.priority`, `sessions.paused`, `session_milestones.decision_id` added to the unreleased `sessions` migration.
- Slot order: "finish work in progress first" (tier 1 live subject, tier 2 re-opened main/Shaping, tier 3 new change/Shaping; then priority, subject start, warm, request time, id); paused changes hold launches; spec "Slot use" rewritten, incl. tier rulings for a subagent with no live main (tier 3) and Shaping generation > 1 (tier 2), and inheritance of pause/priority by new sessions.

Internal (recorded per the contracts rule):
- Migration renamed `202612140000_sessions_create_tables` → `202612200000_sessions_create_tables` (must sort after the latest shipped migration `202612190000_changes_create_tables`).
- `SessionPoolDeps` service fields are `Pick<>` of the existing services (pools also picks `listModels`, `listAgents`); `poolMainSessions` returns a structural `MainSessionsPort`; the pool self-subscribes `deps.bus` to `change.priority-changed`, `change.paused`, `change.resumed`.
- Domain transition `pending` + `launch-failed` → `failed`.
- `SessionRepository` extra methods `listByStates`, `lastActivity`, `decideMilestone`, `setSubjectPriority`, `setSubjectPaused`; the domain `appendActivity(last, update, turn, {at, lastTurn})` takes a context argument (the repository `appendActivity(id, row)` is unchanged); `insert` is idempotent only for a non-null generation.
- Exports added: `sqliteSessionRepository` (`/server`), `fakeAcpAgentCommand` (`/testing`), `errorName` (root).
- Composition: `InputDeliveryToken`, `AppAdapters.agentTelemetryEnv`, `startSessions(scope)` at app start; `mainSessionRequest` reads the changes repository (DI cycle) and passes `phaseKind`.
- ACP adapter: `disposeAll` emits no updates; `SessionTurns.deliver` rejects on a closed session (adapter maps it to `closed`); early updates buffered up to 100 for the first subscriber.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `8e326d9..ef3c779` | approved | n/a |
| 2 | sequential | `f98a8ae..928ee5b` | approved after 1 fix round | n/a |
| 3 | sequential | `3c05dff..3a603a9` | approved | n/a |
| 4 | `session-pool--task-4` | `f98a8ae..d55e340` | approved | `0e424b0` |
| 5 | `session-pool--task-5` | `91cd020..8681c3f` | approved after 2 fix rounds (permission path resolution) | `dcd2ca9` |
| 6 | sequential | `91cd020..abb8cad` | approved after 3 fix rounds + owner-decision rounds 4-5 | n/a |
| 7 | sequential | `cb9c7c0..b3a7023` | approved | n/a |
| final | sequential | `8e326d9..a51b3d6` | whole-branch review "fix first" → one fix wave `a51b3d6`, re-review clean | n/a |
| iteration 2 | sequential | `a3af120..6d80b48` | verify iteration 1 PASS_WITH_WARNINGS; the user asked to fix every warning: W2–W4 docs (`a3af120`), W1 test (`7947307`), S1 test (`00211a7`), W5 plan map (`6d80b48`) | n/a |

---

## Validation

- `bun run check` (typecheck, lint, format:check, test, build) on `b3a7023`: 4580 pass, 0 fail; after the fix wave `a51b3d6`: pass (`bun test packages/session-pool tests/web` 622 pass, 0 fail).

---

## Notes for verify and finalize

- Out of scope, follow-up: nothing calls `RepoWorkspace.openProject` yet (owned by `ui-connections-projects` #50), so on a fresh machine a started change stays `main-session-missing` until the project clone exists.
- Permission policy is location-based: writer roles may run `execute` tool calls located inside the worktree; a shell can still reach beyond it (tighten per agent in `agent-profiles` #158).
- Change-event handlers await a full scheduler pass, so a pause, resume or priority command can return only after a launch it unblocks.
- Follow-up issues opened during brainstorm: #157 `pi-acp-steering`, #158 `agent-profiles`, #159 `acp-v2`.

---

**Next step**: run `/opsx-verify` (iteration 2), then finalize resumes at its start (code review gate, step 2b).
