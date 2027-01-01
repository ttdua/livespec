## Design Summary

Issue #456, milestone M1. An approval covers the content the user saw. Only the owner of a review can change it, and what the user writes with an answer reaches the work.

**Why now.** M1 is accepted when an idea reaches an approved spec with a real agent. The agent can ask for both reviews since #454, but the user cannot read the spec in the gate, and the rule above is broken in four places.

### Broken today

Reproduced on 2026-12-31 on the wired app with SQLite, with temporary tests that were removed afterwards:

| Case | What happens |
|---|---|
| The agent edits the spec delta while an approval of the Define gate is being submitted | the gate is approved with an edit nobody saw |
| The same with Request changes | it is accepted instead of refused as `stale` |
| `withdraw` of the requests service on a Shaping review | the request closes, the Shaping stays in review, and nothing is left to answer |
| Notes given with the approval of a Shaping | the created change does not hold them |
| Inline comments given with the approval of a Define gate | the notes reach the agent, the comments do not |

### Goals

- The user reads and decides a Shaping brief and a Define gate in the web app, without leaving the dialog.
- No answer is stored for content that differs from what the dialog showed.
- Notes, inline comments and edits reach whoever has to act on them.

### Non-goals

- The Plan gate and versions of units: #457. The Ship gate and a dialog for findings: #460.
- Full briefs and notes on timeline rows: #464.
- Correcting an approved spec: `return_to_phase` comes with #457.
- Adding, merging or splitting proposed changes, or editing their intent and scope, on the review. The user requests changes for that.
- A dialog of its own for the change document or the spec delta. They are read in the gate.

### Anti-goals

- An approval that succeeds although something the user did not see was added.
- Text the user wrote that is stored and then reaches nobody.

### Shaping review

- Shows the decisions, the proposed changes, the amendments or the reason for no change, and the findings with their evidence.
- Each proposed change shows its final name, priority, intent, scope, out of scope, constraints, open questions, covered issues and dependencies. A graph shows the dependencies when there are any.
- The user can edit the **name, priority and dependencies** of a proposed change. The edits are part of the answer and are kept in the draft. An invalid name or a dependency cycle is refused with the reason, and the input stays.
- A name that is taken shows the suffix it will get, before the user approves.

### Define gate

- Shows the change document (problem, scope, out of scope, design) and then the spec delta, grouped by capability.
- Each item is marked **New**, **Changed** or **Removed**. A changed one shows a word-level diff, and scenarios are WHEN/THEN cards. Glossary terms, decisions, product and constraints are shown too, so every operation of the delta is visible.
- A toggle shows the raw spec text as a diff.
- When the agent edited a draft after it asked, the dialog says so and shows the newest version. Earlier versions of a draft are not stored.

### Inline comments

- The user comments on a requirement or a scenario of a Define gate, or on a proposed change of a Shaping review. Everything else is commented in the notes.
- A comment belongs to its item, not to a line, so it survives a revision. When the item is gone, the comment stays and says so.
- Comments cannot be edited while an answer is being sent. Those of an earlier round are shown with that round.

### Where the user's words go

| Answer | Notes | Comments | Edits |
|---|---|---|---|
| Approve a Shaping | every created and amended change | the change they are about | the created changes |
| Request changes on a Shaping | the Shaping agent | the Shaping agent | the Shaping agent, as requested changes |
| Approve a Define gate | the main agent | the main agent | none |
| Request changes on a Define gate | the main agent | the main agent | none |

An approval without notes, comments or edits gives the created changes the same context package as today. An approved brief without any change has no receiver; its notes stay on the request, and the dialog says that before the user submits.

### Existing requirements this change alters

| Capability | Requirement | Alteration |
|---|---|---|
| `requests` | Content version and staleness; Answering a request; Request changes and rounds | everything an answer depends on is checked in the transaction that stores it |
| `requests` | Answering a request; Inputs reach the asker | the Input of an answer holds the comments |
| `requests` | Opening a request; Revising a request; Finding decision requests (it defines `withdraw`) | these commands refuse a Shaping review |
| `requests` | Shaping review decides its Shaping | notes, comments and edits are handed to the Shaping |
| `shaping` | Approval creates the changes; User decides the review | an approval takes the edits, the notes and the names the user saw |
| `ui-request-frame` | Main view per request kind; Closed requests and earlier rounds; Answering in the dialog | what a view is given; comments of earlier rounds |
| `role-prompts` | Core livespec skills | what the Shaping agent does during a review and after requested changes |

### Coverage of the merged issues

| Case | Result |
|---|---|
| #53 both dialogs, edits and final names | covered. The edits were in the approved scope of #53 but not copied to #456 |
| #53 comments survive a revision; journeys and matrix | covered |
| #53 comments of an approval reach the agent; comments of earlier rounds; locked while sending | covered; found while working on #249 |
| #53 inline comments as commands of their own | replaced: since #249 comments are part of the answer's draft |
| #343 the three commands refuse a Shaping review | covered; submitting, answering and declining work as before |
| #344 notes in the context package; `livespec-shaping` | covered. Its open questions are settled by decisions 3 and 4 |
| An edit while an answer is submitted | covered for every request kind |
| Drafts can be read from the gate | covered, with the newest version instead of the cited one when they differ |

#389, #433 and #55 were read as well. They follow other rules and stay in #464, #457 and #460.

## Alternatives Considered

### Alternative A: Check in the transaction of the answer; edits are part of the answer
- **Approach**: the versions of the evidence, the review findings and the conditions of the gate are read again in the transaction that stores the answer. Edits on a Shaping review travel with the answer, and the Shaping checks them.
- **Pros**: the rule holds for every request kind and every order of events; the Plan and Ship gates get it for free; a small correction needs no round with the agent.
- **Cons**: changes the ports of `requests` and the approval contract of `shapings`.

### Alternative B: As A, with a read-only brief
- **Approach**: the user requests changes to rename a change or set its priority.
- **Pros**: smaller; enough for the acceptance of M1.
- **Cons**: one agent round for a one-word correction.
- **Why not chosen**: it drops approved scope of #53, which #456 says still counts.

### Alternative C: Check again only the two drafts of the Define gate
- **Approach**: compare the versions of the change document and the spec delta once more when the answer is stored.
- **Pros**: the smallest change.
- **Cons**: a new finding or an edited requirement still slips through.
- **Why not chosen**: it fixes one case of the rule, and #457 and #460 would have to solve it again.

## Agreed Approach

Alternative A, chosen by the owner on 2026-12-31. It is the only one in which an approval covers what was seen for every kind of request, and it follows rule R2 of `30-platform.md` section 7. The Shaping review already checks its version this way.

## Key Decisions

Confirmed by the owner on 2026-12-31:

1. **Edits on the Shaping review are part of the answer**, limited to name, priority and dependencies.
2. **The answer covers the shown content.** It can be sent only while the content on screen has the version that is sent.
3. **Notes of an approval go to every created and amended change.**
4. **A comment on a proposed change goes to that change only.**
5. **Comments belong to a requirement or scenario**, and stay visible when it is gone.
6. **A name taken after it was shown makes the approval `stale`.** The application never creates a change under a name the user did not see.
7. **`open`, `revise` and `withdraw` refuse a Shaping review** with a refusal code of its own. Only the Shaping opens and withdraws it.
8. **A draft edited after the question is shown in its newest version**, with a notice.

Added while writing this document, to be confirmed at this review:

9. **Edits given with Request changes are sent to the Shaping agent** as part of what was requested. Otherwise they would be lost, against the rule of this change.
10. **Notes on an approved brief without a change stay on the request**, and the dialog says so before the submit.

## Open Questions

None.
