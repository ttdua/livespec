# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `pi-acp-steering`
**Iteration**: `1`
**Applied at**: `2026-12-13 12:42` (UTC, `2026-12-13T12:42:15Z`)
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task reviewer, final review and re-review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.pi-acp-steering`
- **Worktree branch**: `pi-acp-steering`
- **Feature branch**: `change/pi-acp-steering`
- **Base branch**: `main`

---

## Commits

- **Range**: `e308506..497e223`, plus the commit that adds this receipt
- **Count**: `9` (before this receipt)

---

## Tasks

- **Completed**: `13 of 13` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

None to public contracts. Internal changes:

- `SteeringGate` internal `GateState`:
  - gained `turn: u64`, as planned in the Contracts revision, and `uncertain: bool`, added by the final-review fix;
  - a `steer` that times out sets `uncertain`, so `finish` still clears pi's queue (design D9);
  - `finish` checks `outstanding > 0 || uncertain`.
- `Ended` (`src/turn.rs`) gained `pi_exited`, so `Turn::run` can pass it to `finish`.
- `turn::is_handled` became `pub(crate)` and is reused by `steering.rs`, instead of a duplicate.
- `Sessions::steer` takes `&self`, not `&mut self`.
- Test fixtures `steer-crash-outstanding.jsonl`, `steer-close.jsonl`, `steer-resumable.jsonl` and `steer-handled.jsonl` were added beside the planned ones. The plan's unit test name `closed_runtime_maps_to_not_running` became `steer_to_a_gone_pi_in_an_open_gate_is_not_running`, and the plan's scenario map is updated.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| `Task 1` | `sequential` | `e308506..9430c61` | spec ✅, quality approved | n/a (sequential) |
| `Task 2` | `sequential` | `7666968..9b4c86a`, plus test fix `413bba9..07c033c` | spec ✅, quality approved | n/a (sequential) |
| `Task 3` | `sequential` | `a2a20a1..413bba9` | spec ✅, quality approved | n/a (sequential) |
| `Final review fix wave` | `sequential` | `d0f6444..497e223` | final review "with fixes" → scoped re-review clean | n/a (sequential) |

Validation on `497e223`:
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test --workspace` (233 passed, 0 failed) all pass.
- `bun run check` passes.
- The steering suite passed 10 consecutive runs.

Rulings recorded during apply:
- An empty `user_message_chunk` is accepted. A guard would shift the FIFO read mapping.
- Accepted as documented limits in the README:
  - a panicked turn racing a new prompt may leave one steer queued;
  - an `injected` answer may follow the prompt response when pi exits.

---

## Next step

Run `/opsx-verify`.
