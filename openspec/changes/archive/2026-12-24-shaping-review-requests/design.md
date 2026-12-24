## Context

`brainstorm.md` holds the agreed behaviour. This document covers how to build it.

Constraints found in the code:

- The store has one SQLite connection. A read or write through the outer `db` inside a transaction deadlocks. This includes the evidence resolver and the Shaping limit, which is read from the app settings.
- `requests` and `shapings` must not import each other. They meet in the composition root.
- A unit typed with one package's tables cannot be passed where another package's tables are needed, and type assertions are banned in production code.
- The Shapings deps resolve the requests service, directly and through the changes adapters. The container reports a cycle for any token on the path a factory was created with, also when a captured resolver asks for it later and the instance exists.
- An approval that is refused has often already written: the second of three creations can fail after the first was inserted.

## Goals / Non-Goals

**Goals:**
- One transaction for the brief and its request, for the answer and its effect on the Shaping, and for declining and withdrawing.
- No code path outside the user's answer that approves a Shaping.

**Non-Goals:**
- A general mechanism for answers that act on other aggregates. Only the Shaping review needs one today.
- Durable closing of a Shaping's session and its open questions (#238).
- The chat's use of Shaping references and the orchestrator's own target parser (#232). `@` search finds Shapings as soon as they are indexed; their chips open nothing until a Shaping dialog is registered.

## Decisions

### D1. The adapter opens the transaction for an answer to a Shaping review

`requests` gets a port `ReviewedShapings` with `transact(work)`. The composition adapter opens the transaction on the app database and calls `work(unit, shaping)`, where `shaping` is bound to that transaction and offers `version`, `approve` and `requestChanges`. This is the shape `StuckRequests` and `UnitRequests` already use, for the same typing reason.

The adapter reads the Shaping limit before it opens the transaction, which avoids the deadlock.

Only the user answers take the port (`UserAnswersDeps`). Nothing that Shapings depend on resolves the user answers, so they can take the Shapings deps eagerly. A throwaway container with this shape resolved in all three orders.

- **Alternative: put the port on the requests service's deps and resolve Shapings on the first call.** The same throwaway container failed with a cycle error in every order.
- **Alternative: pass the unit to the port.** It does not type-check without an assertion.
- **Alternative: route every answer through the port.** Other kinds have no second aggregate, so it would only add a dependency to them.

### D2. A Shaping review is answered by its own command

`answerReview` in `packages/requests/src/server/review-answers.ts` reads the request in the transaction, computes the content version there, decides, applies the decision to the Shaping, then writes the request. `runCommand` keeps serving every other kind.

Reading everything inside the transaction is what makes the staleness check final: a source added between the user's read and the answer is always seen. It also removes the need for the retry `runCommand` has.

### D3. A refusal by the Shaping throws inside the transaction

The Shapings operations return a refusal as a value, possibly after writing. `answerReview` throws it as `ReviewRefused`, so the transaction rolls back, and turns it back into a refusal outside. The caller gets the code `shaping-refused`, the Shaping's message, and `details: { code, details }` with the Shaping's own code and details. They are nested, not merged, because the details of `change-refused` already hold a `code` of the changes service. The set of request error codes stays closed.

### D4. The decisions live in a separate entry, `@livespec/shapings/review` (public)

`approveInUnit`, `requestChangesInUnit` and `shapingVersionInUnit` are exported only there. A repository test allows only the composition root to import it, like `@livespec/requests/user`. The operations take no actor: they always act as the user, because only the user's answer reaches them. They take the id of the answered request and refuse with `not-in-review` when the Shaping is in review under another one.

### D5. A Shaping's reference version is derived from its timeline

The version is 1 plus the number of `sources-added`, `related-issues-recorded` and `findings-recorded` rows. Timeline rows are never changed or deleted, so it only rises, and no migration is needed.

- **Alternative: the row version of the Shaping.** It rises on every progress report, which would make the user's answer stale for no reason.
- **Alternative: the highest source number.** It misses findings and related issues, so a reference made in one round would look current in the next.

Submitting a brief does not raise the version. Each brief has its own request, so nothing has to go stale, and the request can cite the version it reads before the brief is stored.

The prefix is `sh`, as #232 suggests.

### D6. A Shaping review cites exactly its Shaping

Request validation refuses any other evidence for this kind. The version check inside the transaction is only complete if the Shaping is the only thing cited. Every briefing claim cites it too, so claims show as supported.

`openInUnit` then accepts this one gate kind. The reasons gates are excluded do not apply: it has no review findings to check, and its evidence is the row the caller is writing.

### D7. The Shapings domain writes the review's text

`reviewContent` is a pure function that returns the ask, the reason and the briefing lines. The adapter adds the evidence and turns it into a request. The brief's rules and vocabulary stay in `shapings`, and `requests` stays unaware of briefs. Existing changes are named through `ChangeCreator.stages`, so the user reads names instead of ids. A title may contain line breaks, and the ask must be one line, so whitespace in it is collapsed.

### D8. Request changes gives a Shaping review a closed state

`RequestState` gets `{ stage: "changes-requested"; at }`. The notes stay on the round, where they are stored today.

- **Alternative: `withdrawn` with the notes as the reason.** It would say the application dropped a request that the user in fact decided.
- **Alternative: leave it open and awaiting a revision.** It would stay open for ever, because the next brief opens a new request.

The new state is closed like the other two, so `requireOpen` refuses it everywhere without a further change. The usage projector ends the waiting time on Request changes only for the kind `shaping-review`, and on every withdrawal. It reuses the `answered_at` column, so there is no migration.

### D9. The review has no asker; its Inputs go to the newest Shaping session

`MainSessionOf` gets `ofShaping`. The adapter takes the newest session of the Shaping with role `shaping`, also when it has failed: a failed session is replaced later and its unread Inputs move to the successor. A `closed` newest session means the Shaping ended, so nothing is sent.

- **Alternative: only a live session.** Notes given while a failed session waits for its replacement would be dropped.

### D10. Tests at two levels

Package tests use fakes that run a real transaction. Composition tests run the real wiring on SQLite and force a failure with a trigger on either side's table, as `requests-in-unit.test.ts` does.

No user journey is added: this change has no screen. #53 adds the dialog and its journeys.

## Risks / Trade-offs

- [`ui-timelines` is unmerged and maps request states with `{ open, answered, withdrawn }`] → The new state makes that lookup fail to compile, so it cannot be missed. Whichever change merges second adds the entry.
- [`mcp-tools-change` also modifies the requirement "Composition root"] → The edits are in different sentences. Whichever change syncs second re-copies the requirement from the living spec.
- [A session is replaced between finding it and enqueuing the notes] → The window is a few milliseconds and the notes stay readable on the request's round. Accepted.
- [Seeded Shapings in review now store a waiting request, which can change what recorded journeys see] → The replay and Playwright suites run in the last task, and stale entries are recorded again.
- [A Shaping in review from before this change cannot be approved] → It can be declined and opened again. The workbench has not been released.
- [`shaping-refused` hides the reason one level down] → The spec fixes `details.code`, and #53 can show the message as it is.
