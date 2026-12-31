## Context

`brainstorm.md` holds the agreed behaviour. This document says how it is built. Facts that shape it:

- The store has one connection. A read through the outer `db` inside a transaction deadlocks, so a check inside the answer's transaction needs readers bound to that transaction.
- `requests` cannot name the tables of `changes`, `durable-docs`, `reviews` or `references`. `ReviewedShapings` already solves this for one kind: a port opens the transaction and hands the command what it needs bound to it (R3 in `30-platform.md` section 7).
- The reference index is written by projectors inside the writing transaction, so it is current when read through another one.
- `transact` begins immediately, so nothing else writes between the checks and the answer.
- A Shaping keeps only its latest brief; a change keeps only the newest document and delta.
- SvelteKit drops refreshed queries when a form answers with issues, so a refused answer has to refresh from the client.

## Goals / Non-Goals

**Goals:** one place that decides an answer; each rule in the package that owns it; views that read only and never decide.

**Non-Goals:** see `brainstorm.md`. Also: checking the evidence of `open` and `revise` in their transaction. A draft edited after that moment makes the gate show the newer content, and the answer covers what is shown.

## Decisions

### D1. The user's answer runs in one transaction opened by a port
`AnswerUnits.transact(work)` opens the transaction and hands `work(unit, checks)` the checks bound to it: `evidence.resolveMany`, `findings.ofPhase` and `conditions.refusal`. `answer` and `requestChanges` load the request, compute the content version, decide and write inside it. `runCommand` with its gather step and its retry stays for `open`, `revise`, `reply`, `discuss` and `withdraw`.

`DefineGateConditions` moves from `RequestsServiceDeps` to the bound checks, because only an answer asks it.

- **Alternative: compare the versions a second time inside `runCommand`.** It still needs bound readers, and leaves two reads that can disagree.
- **Alternative: a version on the request that every edit raises.** Every writer of an item would have to know the requests that cite it.

### D2. Bound readers reuse the existing reads
| Check | Read through the unit |
|---|---|
| Evidence | `evidenceVersionsOf` over the changes repository and a reference search built on `unit.trx`, wrapped by `withDraftReferences` |
| Drafts | `draftInUnit` and `docIssuesInUnit` of `durable-docs`, sharing the functions behind `draft` and `validate` |
| Findings | `findingsReportInUnit` of `reviews`, sharing the function behind `ofPhase` |
| Conditions | `defineGateConditionsOf` over the two above |

`composition/answer-checks.ts` builds them. They do not pass through `decorateReferenceSearch`, which only tests and counters use. The adapters `reviewFindings` and `gateConditions` of `AppAdapters` still replace a check in tests and fixtures; they must not read the store.

### D3. A Shaping review keeps its own transaction port
`ReviewedShapings` stays: its decision writes, the others only read. `approve` gains `notes`, `comments` and `proposal`. `requests` passes `proposal` on as `unknown`, because it knows nothing of briefs; a proposal on another kind is `invalid-answer`.

### D4. The reviewed proposal
The answer of a Shaping review carries, per proposed change in brief order, `{ base, priority, dependsOn, name }`: the three editable fields and the final name shown.

- `applyProposal(brief, proposal)` in `shapings/src/domain/proposal.ts` is pure and returns the edited brief or `invalid-brief`. It checks the count, the name pattern, unique names, cycles, and that a dependency names a proposed change or an existing change the brief already names.
- `approveInUnit` applies it, creates the changes from the edited brief and stores that brief with the approval, so the Shaping shows what was approved.
- The rules about named changes (`amend-not-allowed`, a dependency that exists) read the edited brief, so removing a dead dependency helps.
- When a created name differs from the one shown, it refuses with `names-changed` and the transaction rolls back. The composition adapter answers this as `names-changed`, which `requests` turns into its own `stale` with the detail `reason: "names"`.
- A brief with proposed changes and no proposal is refused with `invalid-brief`: a caller cannot skip the names.

*Alternative:* store the edits with a command of their own before the approval. Rejected: the brief would change under the Shaping agent without an answer.

### D5. Names are previewed by `changes`
`ChangesService.previewNames(projectId, bases)` answers the names creating the bases in that order would give. It uses the same allocation function as `create`. The app asks it in `approvalOrder`, because the order decides who gets which suffix.

### D6. Rules shared with the browser have a storage-free entry
`@livespec/shapings/proposal` exports `applyProposal`, `approvalOrder` and the types. The form uses it for its preflight, so the browser and the server refuse the same input. The root entry reaches the store and cannot be loaded in a page.

### D7. Notes and comments become notes of the context package
`NewChangeRequest.context` gains `notes`, which `changes` already stores and delivers at Start. A created change gets the notes of the answer, then the comments about it. An amended change gets the amendment's note, then the notes of the answer, through `appendNote`. A comment whose target names no proposed change is treated as a note for all, so it is not lost.

### D8. Edits sent with Request changes become comments
`proposalComments(brief, proposal)` in the same entry gives one comment per edited field. The app adds them to the user's comments before it calls `requestChanges`. They are then stored with the round, shown with it and sent to the agent by the path comments already take.

### D9. A comment has a target and a label
`InlineComment` gains an optional `label`. `target` is stable and names the item: `requirement/<id>`, `scenario/<id>/<name>`, `proposed/<base>`. `label` is what a person reads. A view matches by `target`, and a comment without a match is listed as about something that is gone. Input lines read `<label> (<target>): <text>`, so the agent gets the id it needs for an edit. Comments stored earlier have no label and read as before.

### D10. Only the Shaping owns its review
`open`, `revise` and `withdraw` refuse the kind with `owned-by-shaping`, after `request-not-found` and before the state is looked at. `openInUnit` and `withdrawInUnit` stay the only ways in; their callers hold the Shaping's transaction.

### D11. A view reports what it shows
`RequestViewProps` gains `sending` and `shown`, a hook with `report(content)` and `refusals`. A view reports that it loads, that it failed, or the content version it shows with what it adds to an approval or to Request changes. For a kind that registered a `Main` the frame blocks the submit until the reported content version equals that of the request. After a refused answer `refusals` rises and the Shaping review reads the names again. Content is read again only when the version of the shown request moves, which is after Reload or the user's own answer. Both views therefore carry that version, the one of `RequestDialogView`, next to the content version.

*Alternative:* put the content of every kind into `getRequest`. Rejected: the frame would depend on every kind, and #457 and #460 would each change it.

### D12. The content carries the version it was read at
`getDefineGate(id)` and `getShapingReview(id)` are one query per dialog. The server reads the content version of the request, the content, and the content version again. When they differ it reads again, at most three times, then fails. So a payload never pairs new content with an old version. The living items a delta changes are not part of the version. The app fixes `specConcurrency` to `lock`, so no other change can move them while the delta exists. When `detect` becomes selectable, the versions of the touched items have to count; `define-agent-tools` left the same note for conflicts at the gate.

### D13. Two features on the frame
`features/define-gate` and `features/shaping-review`, each with `domain/` (pure view building), `server/`, `remote/`, `hooks/` and `components/`. They register in `routes/dialog-kinds.ts`. The frame gains `CommentBox`, which both use.

- **Define gate:** the items come from the operations of the draft, joined with the living items. Requirements that disappear with a removed capability are added from the preview, because they have no operation of their own.
- **Closed or older reviews:** the brief belongs to a review when the latest `brief-submitted` step of the Shaping names its request; otherwise the text stored in the request is shown. An approved review takes the names from the Shaping's outcome, because a preview would count the created changes as taken. The view reads again when the version of the shown request moves, not only its content version, which an approval leaves as it is. For a gate, an empty delta is explained by the outcome of the change, and drafts written after the answer's time are marked as newer.
- `RequestKindView.showsBriefing` hides the frame's briefing for the Shaping review, whose briefing repeats the brief.

### D14. The diff is written here
`features/references/domain/text-diff.ts` is a pure longest-common-subsequence over tokens: words for text, with a reference chip as one token so that none is cut in half, and lines for the raw view. It lives there because marked text is rendered with chips. Common starts and ends are cut first. Above 4 million cells it answers one removed and one added block, so a huge text cannot block the server. A library would be a new dependency for about 60 lines.

## Risks / Trade-offs

- [The answer's transaction reads more, so other writes wait longer] → all reads are local SQLite reads that ran before it anyway.
- [An adapter given for tests that reads the store deadlocks] → stated in the doc comment of the port; the existing ones are in memory.
- [An unread name preview blocks the submit] → the view says that it could not be read and offers to try again.
- [Names can be taken again after each refusal] → each refusal shows the new names; nothing is lost, the draft stays.
- [Dependencies on other existing changes cannot be added on the review] → only those the brief names are offered; the user requests changes for more.
- [The frame's journeys and checks see changed screens] → stale recordings are recorded again in the last tasks.

## Migration Plan

No data migration. An older binary reads comments with a label, because its schema ignores unknown keys; this is covered by a test on the stored schema.

## Open Questions

None.
