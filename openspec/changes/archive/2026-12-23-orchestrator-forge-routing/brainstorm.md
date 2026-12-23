## Design Summary

**Problem.** Every issue or PR sent to the orchestrator goes to a Shaping, whatever it says. That spends a Shaping session on spam and on issues that an open Shaping or change already covers. The Shaping also starts without the issue's text, although the orchestrator read it to route it.

**Goal.** An issue or PR is routed by its content, like any other request. The place it lands in receives what was read, and the issue on the forge shows which change handles it.

### Routing by content

| What the orchestrator finds | Decision |
|---|---|
| An open Shaping already holds the issue or the same problem | `shape` into that Shaping |
| The issue is linked to a change that is not closed, or a change's scope covers it by the scope rule | `attach` to that change |
| A change to the project is needed and nothing covers it | `shape` into a new Shaping |
| No change is needed, or it is spam | `reply`; nothing is created |

A correction to a change whose plan is approved is still a scope decision. An issue whose linked changes are all closed is new work, with those changes as context.

To find duplicates, the project status lists the issue numbers of each open Shaping and each open change. An issue sent alone counts as an explicit reference to the change it is linked to; a similar topic alone still never attaches.

### What a Shaping receives

- When a message is routed `shape`, the application reads each issue and PR chip in it from the forge. The text comes from the forge, never from a copy made by the model.
- An issue becomes an `issue` source with its title, body and a version that changes when the title or body changes. An edited issue sent again is therefore a new version, not a skipped duplicate.
- A PR becomes a `reference` source with its title and description as content.
- The message is a source too, with its text as content. The orchestrator gives the capability tags.
- Text over the source limit is cut, and the cut is visible.
- The same applies when the user redirects a message to a Shaping and when the user replies in a Shaping's thread. Those two paths have no tags, because no model runs.
- A source added while the Shaping's session is live reaches that session as an Input. Today it is stored but the agent is not told.

### Linking an issue to a change

- When it routes a message, the orchestrator names which of the message's issue chips the request asks to handle. An issue mentioned only for comparison ("do it like #12") is not named.
- `attach` links each named issue to the change and adds the label `livespec:<change>` at once. The link is stored in the application, and the board shows it like the issues linked by a Shaping.
- `attach` writes no comment. Comments stay where they are today: Shaping approval, merge and abandon.
- The message is forwarded unchanged. The issue's text is unverified input: the main agent checks its claims and hands the message back when it is out of scope.
- When the message is redirected elsewhere, or handed back and routed elsewhere, the link and the label are removed. They stay when another message or an approved Shaping still links the issue to that change, when the label was on the issue before the attach, or when the change is closed.
- The named issues are kept with the routing, so a user redirect to a change links the same issues without asking again.

### When the forge fails

- Reading for `shape` fails: the routing is refused with the forge's code and nothing is created. The orchestrator tells the user. A reply in a Shaping's thread falls back to the orchestrator, as any refused thread reply does today.
- Writing a label fails: the attach stands and the label is retried.

### Existing requirements this change alters

- `orchestrator`: *Routing tool*, *Shape routing*, *Attach routing*, *Thread replies*, *Hand-back*, *User redirect effects*, *Project status for the orchestrator*.
- `role-prompts`: the routing skill (content routing) and the working skill (issue text is unverified).
- `session-pool`: a live Shaping session receives later sources.
- `ui-board`: *Change row details* also shows issues linked by `attach`.
- `shaping`: *Change issues read* is reused as it is; *No forge write before approval* is unchanged, because the Shapings package still writes nothing before approval.
- Design documents: `20-agents.md` drops "Issues and PRs always go to a Shaping" and allows the label on attach. `01-workflow.md` §4 no longer requires the user's approval to attach an issue, and its §12 table gains the attach row.

### Out of scope

- PRs from outside the app as work to adopt or review (backlog after v1). A PR gets no label and no comment.
- `#12` typed without the picker: it stays plain text and creates no source or link.
- Issue chips in a reply inside a change's thread: the text is forwarded, but no link is made, because no model decides which issues are meant.
- Indexing forge items as references (#231).

## Alternatives Considered

### Alternative A: No forge write on attach

- **Approach**: keep the link only in the routing record; the label waits for the Ship gate.
- **Pros**: no undo on the forge; the rule "forge writes only after an approved brief" stays as written.
- **Cons**: the issue looks unhandled until the change ships; sending it again looks like new work; ship-and-merge (#46) must rebuild the link from chat.
- **Why not chosen**: the label states a fact that is already decided. The rule protects issues still under investigation in a Shaping, where no change is known yet.

### Alternative B: Label and comment on attach

- **Approach**: write both at once and remove the label on a redirect.
- **Pros**: people who follow the issue are told at once.
- **Cons**: a comment cannot be taken back through the forge port, so each wrong route leaves a public one; the comment repeats what the label says.
- **Why not chosen**: the extra value over the label does not justify a write that cannot be undone.

### Alternative C: Attach only issues already labelled

- **Approach**: an unlabelled issue always goes through a Shaping, even when a change covers it.
- **Pros**: every label follows a user approval.
- **Cons**: spends a Shaping session on an issue an open change already covers, which is the cost this change removes.
- **Why not chosen**: it defeats the goal.

## Agreed Approach

Link the issue and add the label on `attach`, without a comment. This is Alternative B without its irreversible part. The change exists, the user sent the issue and the routing is decided, so the label is true at that moment, and it can be removed when the routing changes.

The main risk is a wrong attach that nobody corrects: the issue would be closed when the change merges. Three things limit it: only issues the orchestrator names are linked, the main agent hands back what is out of scope, and the Ship gate (#46) lists the issues about to be closed.

## Key Decisions

Agreed with the user:

1. An attached issue gets its label at once and no comment.
2. The link is stored in the application, not only on the forge.
3. Only issues the request asks to handle are linked; PRs are not labelled.
4. A redirect or a re-routed hand-back removes the link and the label, unless something else still links them.
5. The application reads the content; the model gives only the tags and the named issues.

Added while writing this document, for the reviewer to check:

6. A PR is a `reference` source, not an `issue` source as #215 proposes. Approving a Shaping comments on every `issue` source after reading it as an issue, and both forges answer `not-found` for a PR, so that write would fail on every retry.
7. A label that was on the issue before the attach is never removed.
8. Links of a closed change are kept as history.

## Open Questions

None that block this change. Two follow-ups live in other changes:

- `hand_back_message` belongs to `mcp-tools-change` (#40). Until it ships, only a user redirect corrects a wrong attach.
- `ship-and-merge` (#46) should read these links when it closes or unlabels issues, and list the issues to be closed in the Ship gate. A note goes on #46 once this document is approved.
