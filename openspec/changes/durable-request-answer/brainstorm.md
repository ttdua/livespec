## Design Summary

When the user acts on a request, the parties waiting for that action must learn of it even if the
app stops right after the action is stored, or a step after it fails. Today both paths out of
`requests` can lose it:

- **Inputs to the asker** are enqueued after commit. A crash in between loses them.
- **Reactions in `units`** hang on the in-memory `request.answered` and `request.withdrawn`
  events. A crash or a failing handler loses them.

The user cannot repair either loss: an answered request refuses a second answer, and a request
sent back for changes refuses everything until the asker revises it.

After this change:

- Every Input a request command plans is delivered to its session at least once and stored exactly
  once. This covers the answer, Request changes and discussion messages.
- Every answer or withdrawal `units` waits for is applied, during the run after a failed handler or
  at the next app start after a missed event. This covers Stuck requests and amendments. Applying
  one twice changes nothing the second time.
- Clearing the answer draft stays best-effort (R6 of `docs/design/workbench/30-platform.md` §7).

Source: issue #239, which includes #240. Rules: §7 R4 (Inputs) and R7 (`units`).

### Specified requirements this change alters

| Capability | Requirement | Change |
|---|---|---|
| `requests` | Inputs reach the asker | "A failed enqueue SHALL be logged" becomes: committed with the command, retried, then reported. A missing session is still skipped with a warning, and the command still succeeds. |
| `requests` | Answering a request; Request changes and rounds; Discussion does not answer | The Input is committed with the command instead of enqueued after it. |
| `units-and-evidence` | Fix-loop budget; Unit amendments | An answer or withdrawal whose event was missed or whose handler failed is applied later. |
| `composition-root` | Composition root | Registers the new effect handlers and runs the `units` recovery at app start. |

Kept as specified: Input keys, classes, texts and effort triggers (`requests`: Gate decision
milestone, Stuck and scope answer milestone); idempotent enqueue (`inputs`: Enqueue is idempotent
by key); resume of queued Inputs (`session-pool`: Resume after restart).

## Alternatives Considered

### Alternative A: Outbox effect for Inputs, recovery read for `units`
- **Approach**: The command commits an effect that enqueues its Inputs. `units` reads the stored
  answers of what it still waits for at app start, and after a failed handler.
- **Pros**:
  - Follows R4 and R7 as decided in #165 and the working precedent in `reviews`.
  - `requests` does not learn which modules wait for an answer.
  - Session pool behaviour (effort trigger, delivery scheduling) is reused as it is.
- **Cons**:
  - The dispatcher runs effects one at a time, so a slow forge call can delay an answer.

### Alternative B: Enqueue the Input inside the command's transaction
- **Approach**: `inputs` and `session-pool` offer in-unit functions that `requests` calls.
- **Pros**:
  - The Input exists as soon as the answer does; no dispatcher delay.
- **Cons**:
  - An answer with an effort trigger writes tables of two other modules.
  - Delivery still has to be scheduled after commit, so a second mechanism remains.
- **Why not chosen**: More coupling, and it does not remove the after-commit step.

### Alternative C: Outbox effect for `units` as well
- **Approach**: Answering enqueues one effect for the asker and one for `units`.
- **Pros**:
  - One mechanism for both halves.
- **Cons**:
  - `requests` must know its consumers, which reverses the current dependency.
  - Answers lost before the upgrade stay lost.
- **Why not chosen**: The recovery read keeps the dependency direction and also repairs old losses.

## Agreed Approach

Alternative A. The user approved it on 2026-12-23 together with the wider scope below. It applies
the decided rules without new coupling between modules.

## Key Decisions

1. **Scope is both shared paths, not only the answer and Stuck `continue`.** Request changes and
   discussion use the same code path as the answer; amendments use the same handler as Stuck
   requests. A lost Request changes strands the request. A lost amendment answer leaves the
   amendment pending and blocks every later amendment of that unit name.
2. **A target that is gone counts as done.** With no session to receive the Input, the loss is
   logged with ids only and not retried (R10a).
3. **`stop` and a withdrawal still keep a unit stuck.** Recovery applies the same rules as the
   event handler.
4. **Implementation starts after #246 (`requests-in-unit`) is merged.** It rewrites the same
   `units` files. The specs and plan of this change are written against its branch.
5. **#306 (`stale-stuck-request`) stays separate.** Until it lands, recovery can apply an old
   `continue` to a unit that became stuck again under the same stored request, which restarts the
   budget without asking again. #306 has to cover this case.

## Open Questions

1. **Asker replaced before the user answers.** The Input is then queued for the closed session and
   nobody reads it, because Inputs move only at the moment of replacement. This exists today and
   needs no crash. Proposal: keep it out of this change and open an issue `replaced-asker-answer`
   (acceptance: an answer to a request whose asker was replaced reaches the live successor, and the
   successor may revise and reply). It changes who counts as the asker, a rule of its own.
