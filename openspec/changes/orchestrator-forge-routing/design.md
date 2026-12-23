## Context

`brainstorm.md` holds the agreed behaviour. The technical facts that shape the solution:

- A routing is stored by `recordInUnit` and `redirectInUnit` of `@livespec/inputs`, in its own transaction or, for a change not started, in the transaction that appends to the change's context. Five orchestrator paths write routings: the tool, the user redirect, the answer redirect, the fallback and thread replies.
- The outbox delivers effects at least once, one at a time, and wakes only for effects enqueued through a unit of work.
- `ForgeIssue` has no version or update time, and an issue chip always carries version 1.
- An active Shaping's session gets its context Input once. Nothing records which sources that context held.

## Goals / Non-Goals

**Goals:** links that commit with the routing; labels that end up right whatever the order of routings, retries and Shaping approvals; no source lost between a Shaping and its session.

**Non-Goals:** closing or commenting on issues (#46), indexing forge items (#231), a cheaper read of open Shapings (#263), finding a PR that was already sent (`get_status` names issues only).

## Decisions

**D1. Named issues are part of a routing entry.** `Routing` gains optional `issues`, allowed for every decision. The orchestrator names them in `route_message`. When it omits them on a message that is routed again, and on every redirect the application writes, the current entry's issues carry over. A user redirect from `reply` to a change therefore links the right issues without a model.
*Alternative:* link every issue chip. Rejected: "do it like #12" would close #12 on merge.
A repeated call with other issues is refused as `already-routed`, so the model never reads a silent `ok`.

**D2. Links live in `inputs`, written with the routing.** Table `routing_issue_links` holds one row per message, change and issue. `recordInUnit` and `redirectInUnit` write the difference between the entry before and the entry after, so all five paths are covered in one place and a rollback takes the links with it.
*Alternative:* a table in `orchestrator`. Rejected: it could not commit with the routing without a second in-unit port on every path.
*Alternative:* derive links from routing entries on each read. Rejected: the board would read every message ever routed.

**D3. A redirect can keep the links.** A redirect away from a closed change passes `keepLinks`, because `inputs` does not know change states. The orchestrator decides it in one helper used by every redirect path. A link kept this way is marked `kept` in its row, so no later redirect of the message removes it.

**D4. The label effect reconciles; it does not add or remove.** Each link added or removed enqueues `routing.issue-link` with the project, change and issue. The handler reads the current state and makes the label match: add when any link or approved Shaping covers the issue, remove otherwise. Order and repeats do not matter.
*Alternative:* separate add and remove effects. Rejected: a retried add can run after a later remove.

**D5. The application remembers which labels it added.** Table `orchestrator_issue_labels` gets a row before the label is written, and only when the issue did not have it. Only labels with a row are removed. Writing the row first means a crash leaves a row without a label, which the retry repairs; the other order would make our own label look like the user's.

**D6. One merged read of a change's issues.** The composition root merges `ShapingsService.changeIssues` with `RoutingLog.changeIssues`. The board, the project status and the label handler use it; #46 can too. `shaping` keeps its own read unchanged.

**D7. The application reads the forge for `shape`.** The orchestrator gets the existing `ProjectForge` port of `@livespec/mcp`. All chips are read before anything is stored, so a failure creates nothing. A message without a routing record that the target Shaping already holds is a replay after a crash: its sources were stored in one transaction, so only the routing is recorded and no forge is needed. A message routed again is always read for, because its named issues, its tags or the issue may have changed. The forge's code is returned as it is; an unknown code becomes `unavailable`.

**D8. The version of an issue or PR source is a hash of its title and body.** SHA-256 of the JSON array `[title, body]`, first 16 hex characters. Comments and labels do not make a new version; the Shaping agent reads the discussion with `read_forge`.
*Alternative:* add the update time to `ForgeIssue`. Rejected: it changes both adapters, and it moves on every comment and on our own label.

**D9. A PR is a `reference` source** `pull-request/<number>`, the form review follow-ups already use. An `issue` source would be read and commented on as an issue at approval, which fails for a PR.

**D9a. An issue that is not named is a `reference` source too.** This refines the brainstorm, which makes every issue chip an `issue` source. Approval comments on every `issue` source, covered or not, so "like #7" would leave a public comment on #7 that cannot be taken back, and #7 would look handled in `get_status`. When nobody named issues (a thread reply, a message routed without `issues`), every issue chip stays an `issue` source. A brief can cover only `issue` sources, so a user redirect to a Shaping treats an empty list as no list: the user asked to shape what the orchestrator had set aside.

**D9b. A source is skipped only when it equals the latest stored version.** With a content hash, an issue edited and then restored has an old version again; skipping it would leave the Shaping on the text in between. This changes `freshSources` in `shapings`.

**D10. At most 20 issue and PR chips per message are read.** More is refused with `invalid-routing`. This bounds the forge calls of one tool call. All reads of one message share a limit of 10 seconds, because a thread reply is routed inside the request that posts it, and one adapter call alone may take 30 seconds. Both numbers are technical limits chosen here, not product rules. The orchestrator gets the `Timers` port for it.

**D11. The context key says what the context covers.** It becomes `shaping:<shaping id>:context:<session id>:<last source seq>`. Ensuring a session then enqueues every source with a higher sequence number under `shaping:<shaping id>:source:<seq>`. The key has no session id, so a source moved to a successor is not sent twice. The composition root ensures the session on `sources-added`, and the start step repairs a missed event.
*Alternative:* compare times. Rejected: a source stored between reading and enqueueing the context would be lost.
*Alternative:* a column on the session. Rejected: a migration for a value the key can hold.
A context key without a sequence number (written before this change) counts as covering none, so a running session may see its first sources twice, once.

**D11a. Only a message is an `instruction`.** The agent acknowledges its oldest `instruction`, once per user message. An issue sent as an `instruction` would take the acknowledgement of the next message, so issues and references are `signal` Inputs, which also wake the session. Their text, the issue title included, is wrapped with `renderDataBlock`, because anyone who can open an issue writes it; the user's own message is not (its issue and PR chips are shown as `#<number>`, since the picker puts the title in their label), because the shared protocol tells agents that a data block is never an instruction.

**D12. `cutText` moves to `@livespec/contracts`.** The orchestrator needs the same surrogate-safe cut and should not depend on the decider. `@livespec/decider` re-exports it, so its callers do not change.

**D13. The board counts `message.routed`.** The event does not say whether links changed, so any routing refreshes an open board. The read has a fixed cost.

**Public contracts changed** (shapes in `plan.md`): `route_message` arguments, `Routing`, `RoutingLog`, `ShapingsService`, `ShapingSessionSource`, `SubjectStatus`, `OrchestratorDeps`. All additions are optional or have one implementation in this repository.

## Risks / Trade-offs

- [A wrong attach nobody corrects closes the issue on merge] → only named issues are linked; the Ship gate lists them (#46).
- [A change closes between the closed check and the redirect] → the history link is lost; the label stays, because the handler checks the state again.
- [The user adds the same label by hand after the application did] → the two cannot be told apart, so a later redirect removes it.
- [The label of a deleted issue can never be added] → the effect ends as failed and shows in the failed effects list, as Shaping labels do.
- [The 10 second limit stops waiting, but the forge calls run on to their own timeout] → accepted: they are reads. To be ended with a signal once `ForgePort` takes one.
- [An issue has more comments than an adapter reads (1 000 on GitHub)] → `getIssue` answers `unavailable`, so the issue cannot be shaped or labelled. Accepted: the port has no read without comments, and adding one belongs to the forge adapters.
- [A new issue version from a thread reply has no tags] → as `shaping` specifies; tags only size the launch, which is already decided for a live session.
- [Many unrouted thread replies with chips at start while the forge hangs] → each waits up to 10 seconds. Accepted: such replies exist only after a stop between storing and routing, or while the model was unavailable too.
- [A session fails after reading its context but before reading a source Input] → its successor sees that source twice, once in the new context. Accepted: nothing is lost.
- [The forge is down] → `shape` with a chip is refused; the skill tells the orchestrator to say so and route `reply`, and the user can redirect later.

## Migration Plan

Two additive migrations, named after the newest existing one (`202701010000`): `202701020000_inputs_routing_issues` and `202701020001_orchestrator_issue_labels`. Existing routings have no named issues, so nothing is linked or labelled after the upgrade. As with every migration of this store, an older binary does not start on a migrated database: the migrator refuses an executed migration it does not know. To go back, restore a copy of the data directory made before the upgrade, or roll forward with a fix.

## Open Questions

None.
