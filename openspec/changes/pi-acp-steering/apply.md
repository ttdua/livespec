# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `pi-acp-steering`
**Iteration**: `2`
**Applied at**: `2026-12-13 15:16` (UTC, `2026-12-13T15:15:51Z`)
**Executor**: `subagent-driven-development`
- implementer: `superspec.implementer`;
- task reviews and the final whole-branch review: `superspec.task-reviewer`.

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.pi-acp-steering`
- **Worktree branch**: `pi-acp-steering`, rebased on `origin/main` `e96f9e1` (session-pool #161) before iteration 2
- **Feature branch**: `change/pi-acp-steering`
- **Base branch**: `main`

---

## Commits

- **Range**: `e96f9e1..a67b05f`, plus the commit that adds this receipt
  - iteration 1 is `85cc030..4ccb4b6`, rebased;
  - iteration 2 is `bd13a75..a67b05f`.
- **Count**: `22` before this receipt (21 commits plus the lane merge `a3e12bb`)

---

## Tasks

- **Completed**: `20 of 20` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

Cumulative across iterations.

**Iteration 2 (artifact-level, decided with the user):**
- The public `session/update` `user_message_chunk` for steered messages and the end-of-turn cleanup (`clear_queue` / `follow_up`) are **withdrawn**. They broke the shared agent runtime contract: no other ACP v1 adapter reports steered messages as read, and clearing makes `injected` revocable.
- `SteeringGate` shrank to `{ open, turn }`, with `open() -> u64`, `steer(runtime, message)` and `finish(token)`.
- `SteerOutcome` became `{ NotRunning, Injected, Refused }`.
- `plan.md` Contracts and the iteration 2 scenario map record both changes.
- The unit test `closed_pi_in_an_open_gate_is_not_running` was renamed to the plan's name `steer_to_a_gone_pi_in_an_open_gate_is_not_running`.
- The `handled` → `Injected` mapping is covered black-box by `handled_steer_is_injected_without_update`. There is no separate unit test.

**Iteration 1 (internal, kept where still relevant):**
- `turn::is_handled` became `pub(crate)` and is reused by `steering.rs`.
- `Sessions::steer` takes `&self`.
- Extra fixtures were added beside the planned ones. The fixtures that iteration 2 made obsolete are deleted.
- Withdrawn in iteration 2:
  - `Ended.pi_exited`;
  - `GateState.uncertain` and `outstanding`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| `Task 1` (iteration 1) | `sequential` | `85cc030..b8fe872` (rebased) | spec ✅, quality approved | n/a |
| `Task 2` (iteration 1) | `sequential` | `2a9d2d4..e5871d2`, plus test fix `99b3cfe` | spec ✅, quality approved | n/a |
| `Task 3` (iteration 1) | `sequential` | `e04c293..dafe155` | spec ✅, quality approved | n/a |
| `Task 4` | `sequential` | `7f35dd9..bd9435a`, plus guard test `fc69ba1` | spec ✅, quality approved (minors fixed or accepted) | n/a |
| `Task 5` | `pi-acp-steering--task-5` | `7f35dd9..f984464` | spec ✅; quality approved after review fixes `f984464` | `a3e12bb` |
| Final review | `sequential` | `e96f9e1..a67b05f` | ready to merge; 3 minor doc fixes applied in `a67b05f` | n/a |

**Validation on `a67b05f`:**
- `cargo fmt --all -- --check` and `cargo clippy --workspace --all-targets -- -D warnings` are clean.
- `cargo test --workspace`: 221 passed, 0 failed, 1 ignored.
- The `steering` suite passed 10 runs in a row.
- `bun run check`: exit 0, 4585 pass, 0 fail. It ran after `bun install --frozen-lockfile`, which the rebase onto the new `session-pool` package needed.
- `grep -rnE "clear_queue|follow_up|user_message_chunk|take_one|uncertain" crates/pi-acp/src` finds nothing.

**Guard check:** the parent restored the iteration 1 code. `late_steer_is_kept_for_the_next_run` then fails, and with the current code it passes.

**Rulings (iteration 2):**
- A steer lost because pi itself exited mid-turn is accepted as a documented limit. The spec forbids the adapter from removing a steer, not process death. Cost if wrong: one steer is lost on a pi crash.
- A timed-out `steer` (`-32005`) that pi still queues may be delivered twice if the host resends it. This is documented in the README. Cost if wrong: a duplicated Input on an RPC timeout.

**Follow-up:** #162 `session-pool-steering-wire`. Until it lands, the session pool cannot steer real adapters.

---

## Next step

Run `/opsx-verify`.
