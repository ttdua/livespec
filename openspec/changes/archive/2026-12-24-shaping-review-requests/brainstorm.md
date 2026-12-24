## Design Summary

### Intent

A Shaping turns an idea into changes, and only the user may approve it. Today the brief claims to open a review, but no request is stored and nothing connects an answer to the Shaping. No user action can approve a Shaping, so no change is ever created from one. This change makes the review a real request whose answer decides the Shaping (#195).

### Goals

- A submitted brief and its review request are stored together, or neither is.
- Approving the request creates the proposed changes and closes the request. If the approval is refused, the request stays open and the Shaping stays in review.
- Request changes ends the round. The next brief opens a new request.
- Declining a Shaping in review withdraws its request.

### How it behaves

| The user or agent does | Shaping | Review request |
|---|---|---|
| Agent submits a brief | in review | opened, one per round |
| User approves | approved, changes created | answered |
| User approves, but the approval is refused (for example `amend-not-allowed`) | still in review | still open, and the refusal names the reason |
| User requests changes with notes | next round, open for findings and a new brief | closed as "changes requested", with the notes kept |
| User declines | declined | withdrawn |
| A source is added during the review | still in review, with the source | still open; an answer based on the earlier read is refused as `stale` |
| Agent reports progress during the review | timeline row | unchanged; the user's answer stays valid |

- **What the review cites:** the Shaping itself, which holds its sources and findings. This works the same for a Shaping that has only a message.
- **What the review says:** the agent briefing lists the decisions, each proposed change, each amendment, the reason for no change, and each finding with its status.
- **Who receives the notes:** the session the Shaping has when the notes are delivered, not the one that wrote the brief. A session can be replaced during the review, and the notes must not go to the old one.
- **After an approval:** the Shaping agent gets no Input, because its session closes with the Shaping.

### Non-goals

- The review dialog (#53) and other gates or request kinds.
- Closing the Shaping's other open requests (questions) and its session durably when it ends: #238.
- An agent tool to reply in a request's discussion. None exists today.
- Making single issues and messages referenceable.

### Anti-goals

- A second way to approve or request changes that skips the request.
- An approval based on sources the user has not seen.

### Living specs touched

- `shaping`:
  - "Shapings service surface", "User decides the review", "Approval creates the changes", "Approval is all or nothing": **altered**. Approve and Request changes run only as part of answering the review request.
  - "Shapings ports", "Shaping review request": **altered**. The review is stored with its content, and it can be withdrawn.
  - "Decline": **altered**. It says today that a pending review request is left to its owner; declining now withdraws it.
  - **Extended** with Shapings as referenceable items.
- `requests`:
  - "Request changes and rounds": **altered** for the Shaping review only. Other kinds stay open and wait for a revision; a Shaping review closes. It also no longer needs an asking session.
  - "Answering a request": **altered**. An answer to a Shaping review can be refused by the Shaping.
  - "Inputs reach the asker", "Gate decision milestone": **altered**. Notes go to the Shaping's current session, and an approval sends no Input.
  - "Gates are not opened inside a caller's transaction": **altered**. The Shaping review becomes the one exception, because it has no review findings to check and cites only the Shaping being written.
- `references-search` / "Reference kinds and prefixes": **altered**. Adds the kind `shaping`.
- `composition-root`: **extended** with the wiring of the two aggregates.

The last two are not in the issue's capability list. They follow from the choice of evidence.

## Alternatives Considered

### How the two aggregates commit together

#### Alternative A: The answer decides both, in one transaction
- **Approach**: answering the review request also approves the Shaping or starts its next round. Submitting and declining write the request in the Shaping's transaction.
- **Pros**: a refused approval leaves both sides unchanged; there is one way to decide; it follows rule R3 of `30-platform.md` §7.
- **Cons**: answering a request can now be refused for a reason that belongs to the Shaping.
- **Chosen** (see Agreed Approach).

#### Alternative B: Outbox effect with repair on read
- **Approach**: the answer closes the request, and an effect approves the Shaping afterwards.
- **Pros**: the two aggregates stay further apart.
- **Cons**: the request is already closed when the approval turns out to be refused.
- **Why not chosen**: breaks the acceptance criterion that a refused approval leaves the request open.

#### Alternative C: The Shaping's command drives the answer
- **Approach**: the user approves the Shaping, and that command answers the request.
- **Pros**: the approval code stays where it is.
- **Cons**: a second way to answer a request, outside the only entry allowed to do so, which would have to repeat the staleness and state checks.
- **Why not chosen**: weakens the rule "Only the user answers".

### What the review cites

#### Alternative D: The Shaping, as a new kind of reference
- **Approach**: a Shaping becomes a referenceable item, and its review cites it.
- **Pros**: one rule for every Shaping; new sources make an old answer stale while progress does not; Shapings appear in `@` search, as the UI design expects.
- **Cons**: touches two more capabilities.
- **Chosen**.

#### Alternative E: Exempt the Shaping review from the evidence rule
- **Approach**: a Shaping review may be opened without evidence that can go stale.
- **Pros**: least work.
- **Cons**: the user could approve without knowing that a source had just arrived; cited issues would show as missing, because issues are not indexed.
- **Why not chosen**: leaves a hole in a rule that protects every gate.

#### Alternative F: Index every source
- **Approach**: issues and messages become referenceable items of their own.
- **Pros**: the most detailed evidence.
- **Cons**: new kinds and a new version scheme for each source, plus a copy of forge data that goes out of date.
- **Why not chosen**: much larger than this change needs, and rule R8 prefers not to keep such copies.

## Agreed Approach

Alternatives A and D. An approval does not stand if the changes cannot be created, which is the test §7 sets for one transaction. Citing the Shaping gives every review evidence that exists and changes exactly when the material under review changes.

## Key Decisions

- The answer to the review request is the only way to approve a Shaping or request changes. The direct commands are removed. Declining stays a command on the Shaping, because it is also possible outside a review.
- Each round has its own request. Request changes closes the current one and keeps its notes.
- A refused approval returns the Shaping's own reason, so the user knows what blocks it.
- Whether the material has changed is checked again at the moment the answer is stored, because the orchestrator can add sources without a user action.
- Notes go to the Shaping's current session; an approval sends the agent nothing.
- This settles #165 for this pair: Shaping and review request follow R3. The §7 table is updated.
- A Shaping that was already in review before this change has no stored request. It can be declined but not approved. The workbench has not been released, so there is no migration.

## Open Questions

None.
