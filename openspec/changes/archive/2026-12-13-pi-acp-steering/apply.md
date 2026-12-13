# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `pi-acp-steering`
**Iteration**: `3`
**Applied at**: `2026-12-13 16:01` (UTC, `2026-12-13T16:01:14Z`)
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

- **Range**: `e96f9e1..eb334dd`, plus the commit that adds this receipt
  - iteration 1 is `85cc030..4ccb4b6`, rebased;
  - iteration 2 is `bd13a75..9e1312b`;
  - iteration 3 is `12bbec6..eb334dd`.
- **Count**: `29` before this receipt

---

## Tasks

- **Completed**: `23 of 23` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

Cumulative across iterations.

**Iteration 3 (internal):**
- `runtime.rs` gains `rpc_timeout()` and `rpc_timeout_from()`, plus the test-only variable `PI_ACP_TEST_RPC_TIMEOUT_MS`. It follows the `PI_ACP_TEST_PANIC_ON_PROMPT` precedent; absent, empty, zero or invalid values keep `RPC_TIMEOUT` (10 s).
- No public contract changed.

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
| `Task 6` (iteration 3) | `sequential` | `12bbec6..a5f6206`, plus review minors `5d41c60`, `c6c7a89` | spec ✅, quality approved (5 minors fixed) | n/a |
| Final review (iteration 2) | `sequential` | `e96f9e1..a67b05f` | ready to merge; 3 minor doc fixes applied in `a67b05f` | n/a |

**Validation on `eb334dd` (iteration 3):**
- `cargo test --workspace`: 223 passed, 0 failed, 2 ignored (the opt-in `real_pi` tests).
- The steering suite passed 10 runs in a row.
- `bun run check`: exit 0, 4585 pass, 0 fail.
- Mutation check by the parent: with `rpc_timeout()` forced to 10 s, `steer_timeout_is_a_runtime_failure` fails; with the change it passes.
- Real pi:
  - command: `PI_ACP_REAL_PI=1 cargo test -p pi-acp --test real_pi steer_reaches -- --ignored`;
  - setup: pi 1.10.0, default model `claude-opus-5-5`;
  - result: passed in 15.2 s, with the steer `injected` and the final answer containing `BANANA`.
- The flaky test `mcp-library` `sdk-probe` from verify iteration 2 is outside this change and is tracked as #163.

**Validation on `a67b05f` (iteration 2):**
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
