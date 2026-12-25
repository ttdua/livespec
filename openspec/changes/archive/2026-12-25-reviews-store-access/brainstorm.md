## Design Summary

### Intent

A request that a review command opens or withdraws is part of that command. Today three `reviews` commands write the request before or after their own transaction, so a crash or a failure can leave "waiting for you" and the review state disagreeing. This change makes each command and its request commit together or not at all, as rule R3 of `docs/design/workbench/30-platform.md` §7 requires (#303).

It also replaces a scan of every Input of a project with one lookup by key (merged from #236), and settles three leftovers of #246.

### What goes wrong today

| Command | Order today | Left behind by a crash or failure |
|---|---|---|
| Opening a round over the cap | decide, then open the Stuck request, then store its id | a Stuck request the review budget does not know, until the round is opened again |
| Requesting a finding decision | open the request, then store the pending decision | a request in "waiting for you" that belongs to no decision |
| Closing a finding as `fixed` while a decision is pending | close the finding, then withdraw the request | a request that still waits for the user about a finding that is already fixed |

The third row is not in the issue. It was found while reading the code, and the user agreed to include it.

### Goals

- An over-cap opening stores the Stuck request and its id on the budget together.
- Requesting a finding decision stores the request and the pending decision together. A refusal opens nothing.
- Closing a finding as `fixed` withdraws its pending decision request together with the disposition.
- Checking whether a change's context Input was enqueued takes one Input query, whatever the number of Inputs in the project.
- The living specs and the §7 table describe what the code does.

### Failure behaviour

- If the request cannot be written, the command stores and publishes nothing, and can be repeated.
- `closeFindings` takes several items. A refused item still refuses only itself. If withdrawing a request fails, the whole call fails and closes no finding; today the findings are closed and a warning is logged.
- Withdrawing a request that is already answered or withdrawn does nothing, and the finding is still closed.
- A request left by an earlier crash is picked up when the same command is repeated, because requests stay idempotent by key.
- A failed handoff Input still does not undo a disposition.

### Leftovers of #246

- The `composition-root` spec says that units and reviews use the requests service for these requests. Both statements are corrected.
- The test "A refused finish publishes no attempt" also asserts the raised Stuck request and its stored id.
- The test "No resolver call inside a transaction" cites a change, as its scenario says.

### Non-goals

- Closing a change or Shaping durably, with its requests and sessions (#238).
- Making the handoff Input durable. It stays best effort after commit.
- Any change to the text or options of the requests, or to the screens.
- Repairing requests orphaned by an earlier crash when nobody repeats the command.

### Anti-goals

- A second way to write in `reviews` that skips the shared transaction, so that a later command repeats the mistake.

### Living specs touched

- `review-findings` / "Review-round cap": **altered**. The Stuck request and its id commit together.
- `review-findings` / "Finding decision request": **altered**. The request and the pending decision commit together.
- `review-findings` / "Closing findings": **altered**. It says the pending request is withdrawn "after commit"; it is now withdrawn with the disposition.
- `review-findings` / "Incoming findings" (the handoff Input): unchanged and relied on.
- `inputs`: **extended** with reading an Input by its key. It relies on "Enqueue is idempotent by key", which makes keys unique in the whole store.
- `composition-root` / "Composition root": **corrected** for units and reviews.
- `requests` / opening and withdrawing inside a caller's transaction: unchanged and relied on.

## Alternatives Considered

### Alternative A: Every reviews write shares one transaction with its requests
- **Approach**: all `reviews` commands write through one path that can also open and withdraw requests in the same transaction, as `units` does since #246.
- **Pros**: closes all three gaps; one write path, so a later command cannot fall outside it; follows a pattern already in the code.
- **Cons**: commands that need no request also go through it; a failed withdrawal now fails the whole `closeFindings` call.
- **Chosen** (see Agreed Approach).

### Alternative B: Only the affected commands use the shared transaction
- **Approach**: the three commands get their own path, and the others keep the current one.
- **Pros**: fewer lines change.
- **Cons**: two write paths with the same retry, versioning and publishing rules.
- **Why not chosen**: the copies can drift apart, and a new command can pick the wrong one.

### Alternative C: Outbox effect
- **Approach**: the command records an effect that opens or withdraws the request later.
- **Pros**: allowed by the rule (R4).
- **Cons**: the request does not exist when the command answers.
- **Why not chosen**: an over-cap opening answers with the request id, and a decision is stored with it. A withdrawal could work this way, but the request would keep waiting for the user until the effect ran.

### Alternative D: Leave the withdrawal for a later issue
- **Approach**: fix only the two commands named in #303 and record the third in §7.
- **Pros**: keeps to the issue as written.
- **Cons**: a fixed finding can still leave a request waiting, with nothing to repair it.
- **Why not chosen**: the operation it needs already exists, and the same code is being changed.

## Agreed Approach

Alternative A, including the withdrawal. By the test in §7, none of these decisions stands without its request: a review at its cap needs a question the user can answer, a pending decision needs its request, and a fixed finding must not keep asking.

## Key Decisions

- A review command and the requests it opens or withdraws commit together or not at all.
- A command writes a request only after its checks have passed on the state read in the same transaction.
- A failed withdrawal fails the `closeFindings` call instead of being logged. This changes specified behaviour and was agreed with the user.
- Inputs can be read by key through the public API of `@livespec/inputs`. No migration is needed, because the key column is already unique.
- The two #303 rows of the §7 table become "follows", and a row is added for the withdrawal.

## Open Questions

None.
