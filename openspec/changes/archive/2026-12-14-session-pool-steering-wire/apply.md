# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `session-pool-steering-wire`
**Iteration**: `2`
**Applied at**: `2026-12-14 14:30` (UTC; iteration 1 at 13:45)
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer and final whole-branch reviewer `superspec.task-reviewer`; Task 5 gate commands run by the controller)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.session-pool-steering-wire`
- **Worktree branch**: `session-pool-steering-wire`
- **Feature branch**: `change/session-pool-steering-wire`
- **Base branch**: `main`

---

## Commits

- **Range**: `247915f6..ad52fa58` (iteration 1: `247915f6..208c598a`; receipts and the iteration-2 doc fix follow)
- **Count**: `13`

---

## Tasks

- **Completed**: `14 of 14` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `STEERING_IDLE_META`: exported from `acp/v1/connection.ts` in Task 1 instead of in Task 4. This was a pre-flight ruling, and Task 4's test imports the constant. The shape is unchanged.
- Fake scenario fields (`testing/fake-acp-agent.ts`): `steeringIdle` was dropped because no test reads it. The idle `startedNewTurn` case is covered by the scripted `SessionTurns` tests. Only `steeringReply` remains (internal; plan.md Contracts and design.md D6 updated).
- Test helper: `linkFakeAgent(dir, name)` lives in `testing/fake-agent.ts` and is exported from `@livespec/session-pool/testing`. It replaces `acp/test-support.ts` `linkBun` and the planned `tests/web` `linkAgent`, which would have duplicated it (Task 3 review; internal; plan.md and tasks.md updated).
- `testing/fake-acp-agent.ts` answer values were switched to `injected` / `promptRequired` in Task 1, ahead of the Task 3 rewrite. This kept every commit green (controller-approved).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `247915f6..c8fb327c` | Approved (2 minors: one folded into Task 2, one rejected by ruling) | n/a |
| 2 | sequential | `d67ada81..3ee8c7c2` | Approved (minors deferred) | n/a |
| 3 | sequential | `c5a24655..cb9a9a71` | Approved after 1 fix round (4/4 addressed) | n/a |
| 4 | sequential | `23c213f9..107603dd` | Approved (minors deferred) | n/a |
| 5 | sequential | `96616a7d..208c598a` | Gate green: `bun run check` 5569 pass / 0 fail; cargo fmt, clippy `-D warnings`, `cargo test -p pi-acp` green | n/a |

Final whole-branch review (`247915f6..208c598a`): **Ready to merge**. No Critical or Important findings.

Iteration 2 (finalize code review gate: approved with notes, the note was doc-only): `ad52fa58` updated `docs/design/workbench/20-agents.md`. The agent matrix no longer says pi-acp steers "after #157", codex-acp is shown on the `default` `hold` profile, and roadmap item 1 marks #162 done.

Open minors, none blocking:
- `crates/pi-acp/tests/steering.rs` `exchange(state)` takes the first match and has no count assertion.
- The `turns.test.ts` "steering stays on" loop uses `Bun.sleep(0)`, and `i4` is inlined.
- The spec scenario "Idle answer starts a turn with the Input" mentions the fake. The test uses scripted IO, because the race is not deterministic on the fake.

---

## Next step

Run `/opsx-verify`, then re-enter finalize at step 3 (checkout the feature branch). The gate note was wording-only, so the code review gate does not reopen.
