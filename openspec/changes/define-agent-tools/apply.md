# Apply Receipt

**Change**: `define-agent-tools`
**Iteration**: `1`
**Applied at**: `2026-12-30 22:03`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.define-agent-tools`
- **Worktree branch**: `define-agent-tools`
- **Feature branch**: `change/define-agent-tools`, created at step 0 on the artifact commit `9dc8265e`, because the session already ran in a worktree on branch `define-agent-tools`
- **Base branch**: `main` (`70c8932f` is merged into this branch)

---

## Commits

- **Range**: `9dc8265e..66869936` (this receipt follows it)
- **Count**: `57`, lane merges and the merge of `main` included
- Nothing is pushed.

---

## Tasks

- **Completed**: `27 of 27` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Checks

All on `66869936`, one after the other under `caffeinate`.

| Check | Result |
|---|---|
| `task check` | exit 0; 13825 pass, 4 skip (opt-in agent smoke tests), 0 fail |
| `task test:os` | exit 0; 35 pass, 2 skip |
| `task e2e:journeys:replay` | exit 0; 305 of 305 |
| `task e2e:technical:replay` | exit 0; 419 cache entries replayed |

- During the lanes "Merged on the forge during a push" timed out at 5 s several times while the machine was loaded. Its file also timed out on the unchanged `9dc8265e`. It passed in the run above.

### Follow-up of the first verify

The first verify (`1fbabbb4`) passed with one warning and four suggestions. The user decided to fix them before the PR: `a2f870c5` (spec and design), `da86d09c`, `95614dad`, reviewed by `superspec.task-reviewer` (PASS), and one more commit that rewords a tool hint after the second agent run, read by the parent only.

### Runs with a real agent

**Second run**, on `95614dad`, with the same setup and one restart of the app right after Request changes:

- The session was resumed, the agent edited the delta and the same request was approved in round 2, revision 4 of the delta.
- `request_gate` was refused once with `invalid-docs`; the agent repaired the spec and asked again.
- Three calls still failed with `invalid-reference` before the agent used `search_project`: at the start of `define` no result of `get_status` holds a reference. The hint names `search_project` now; the run was not repeated after that.
- Not covered: the web app in a browser, an agent that cannot be resumed, the Shaping before the change.

**First run**

On `b9a4212f`, before the final fixes: `pi-acp` built from this repository with `claude-code/claude-haiku-5-5`, the app's container, MCP over HTTP and a small test repository. A script outside the repository played the user.

- The agent wrote the document and the delta, asked one question and requested the gate. After Request changes it edited the delta and requested again. The same request was approved in round 2, revision 3 of the delta.
- Three calls failed with `invalid-reference`, because no tool said what a reference looks like. The descriptions and the message say it now.

---

## Cases of #454

`ca/` is `tests/web/composition/change-agent/`, `mcp/` is `packages/mcp/tests/`.

| Case | Test |
|---|---|
| Writes the change document and the spec delta | `ca/acceptance` "From Start to an approved Define gate"; `ca/delta` |
| Asks questions, reports progress, acknowledges or hands back a message | `ca/gate` "Question about the change"; `ca/messages`; journey "Agent progress rows / Progress of the main agent" |
| Requesting again after Request changes opens the next round of the same gate | `ca/gate` "Next round after Request changes", "Successor revises the gate"; `ca/acceptance` |
| `get_status` of a change | `ca/status` "Status at the start of define", "Status after the approval", "Notes of Request changes" |
| #40: refused outside the phase kinds that allow it | `mcp/tools/change-state` "Every phase kind"; `tests/repo/change-authoring-parity` |
| #40: no tool takes an answer or outcome | `mcp/tools/main-agent` "No main agent tool takes a decision" |
| #40, comment from #46: no delta write on a closed change | `ca/delta` "Delta write after an abandon" |
| #40: review tools, `submit_verdicts`, findings in `get_status`, findings closed `fixed` | not here: #460 |
| #40: comments on `report_stuck` and subagents | not here: #458 |
| #337: a reply appears and changes no state, round or revision | `ca/messages` "Reply appears in the thread" |
| #337: a request of another subject cannot be replied to; a successor may reply | `ca/messages` "Request of another subject"; `packages/requests` "Successor replies" |
| #339: `get_status` of a Shaping | `ca/status` "Status during the review" |
| #339: a tool is listed exactly when its check allows it | `ca/status` "Listed exactly when allowed" |

---

## Contract deviations

**Public, decided by the user (2026-12-30)**
- `RequestErrorCode` `gate-conditions-unmet`, port `DefineGateConditions` with `RequestsServiceDeps.conditions` and `AnswerContext.conditions` (`@livespec/requests`), `defineGateContentRefusal` (`@livespec/changes`): an approval checks the content of a Define gate again. The final review found that an open gate could be approved after the delta became invalid or empty; reproduced before the fix.
- Supporting exports missing from the plan, kept: listed in `plan.md` under "Supporting exports".

**Internal**
- `FakeChangeUnits` takes its bound fakes as one object; `statusReaderBySubject` takes one reader per kind.
- `AppAdapters.gateConditions` and `UiAdapters.gateConditions`: a seam for the development fixtures, which approve Define gates of changes without content. Without it the real conditions apply.
- `document-written` rows also carry the phase.

**Spec changes made during apply**
- `mcp-tools-change`: a content longer than 50 000 characters as JSON is `invalid`; dropped units are left out of a status; a started change without its pack answers `pack-not-installed`; scenario "Spec broken after the request".
- `requests`, `change-lifecycle`, `ui-request-frame`: the check on approval and its message.
- `change-lifecycle`: progress text is trimmed and a blank one refused.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `define-agent-tools--task-1` | `9dc8265e..bdc85afd` | PASS | `aedf0d92` |
| 2 | `define-agent-tools--task-2` | `9dc8265e..6cbe968c` | PASS | `f6ee7f1e` |
| 3 | `define-agent-tools--task-3` | `9dc8265e..d629922a` | PASS | `797363ab` |
| 4 | `define-agent-tools--task-4` | `9dc8265e..9433ad2b` | PASS | `5e8e7372` |
| 5 | `define-agent-tools--task-5` | `8d7adcb8..19e17506` | PASS | `44daf2ed` |
| 6 | `define-agent-tools--task-6` | `8d7adcb8..a9aaee44` | PASS after 1 fix round | `09391d2b` |
| 7 | `define-agent-tools--task-7` | `9dc8265e..2bc5ade4` | PASS | `2c095386` |
| 8 | `define-agent-tools--task-8` | `6aab1011..a8da558b` | PASS | `3a655578` |
| 9 | `define-agent-tools--task-9` | `38e56a78..84cb1555` | PASS | `1aab9533` |
| 10 | `define-agent-tools--task-10` | `ffa75663..76156426` | PASS | `8e482298` |
| Final review | `define-agent-tools--final-fixes` | `9dc8265e..b9a4212f`, fixes `51324f24..e6970c67` | CHANGES_REQUESTED, then PASS after one fix wave | `024a88ae` |

- Small findings of passed reviews were fixed in the lane before its merge; the parent read those diffs, no reviewer did.

---

## Rulings

- `evidence` and `claims` of `request_gate` may be left out. A requirement's `capabilityId` accepts ids as `search_project` returns them.
- The working skill keeps naming the Plan and Ship gates and other tools of later milestones; a rule says what to do when a tool is missing.
- A paused change can still be approved: a pause holds the agent, not the user.
- `DISCUSSION_KEY_PREFIX` keeps its name, although answers use the prefix too.
- Recordings that show the prompt set version were recorded again, in commits of their own.

---

## Known limitations

- An approved spec cannot be corrected until #457 brings `return_to_phase`.
- An edit in the moment an answer is submitted can still be missed, the check of the gate's content included: #456.
- The drafts a gate cites cannot be opened from the request dialog: added to #456.
- A gate whose delta was emptied after Request changes stays open until an operation is added: #457.
- A request opened while its change is being abandoned can stay open: #463.
- Going back to an older binary needs the database backup from before the update.
- Some tests were written after the code, among them the `self` gate in the status and two condition tests of `decideAnswer`; the task reports name them.

---

## Next step

Run `/opsx-verify`.
