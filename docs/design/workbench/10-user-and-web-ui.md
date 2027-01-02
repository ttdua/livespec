# A1 User ↔ web UI (DRAFT, being discussed)

Status: **approved design reference** (2026-12-06); superseded rules are kept for their reasoning, and 01-workflow.md wins on conflict. Mockups come later.

**Layout sketches in this file are examples to illustrate content, not the
final design.** Only the listed decisions are binding once approved.

## Opening the app

- `livespec` starts the background app and opens the browser at
  `http://127.0.0.1:<port>/` (port 4317 unless configured; `localhost` works too).
  If the app is already running, the command opens a new tab on that instance.
- Several tabs are kept live over SSE. Closing every tab does not stop the app or
  its workers.
- First run: environment check (`git`), then **Connections**, then **Add
  project**. `pi` and `pi-acp` are checked in the agents settings, where the
  worker agents are registered; adding a project does not need them.
- After the first clone of a project, **Initialise specs** is offered once;
  later "Init specs" lives in the project settings next to the project's
  maintenance actions (Delete project), not on the board.
- The first screen is the **project list**.

## Connections (forge accounts)

The user connects accounts explicitly: Settings → Connections → **Connect** →
choose GitHub or Gitea → choose one of the accounts already logged in to the CLI.

| Forge | Accounts offered | Token |
|---|---|---|
| GitHub | every host/account in `gh auth status` | `gh auth token -h <host> -u <user>` |
| Gitea | every login in the `tea` config (url, user) | the login's token, read from the `tea` config file; `tea` is never run |

- A connection stores only *which* account (forge, host, user, tea login name).
  The token is read again when needed and kept in memory for a few minutes, so a
  re-login or refresh in the CLI is picked up without reconnecting.
- Each project is bound to one connection; commands pass the user explicitly,
  so the CLI's active account does not matter.
- Workers never see a token (D8).

### Permission check

On connect, and when the user presses **Check again**:

| Forge | How the scopes are read | Required | When missing |
|---|---|---|---|
| GitHub | `X-OAuth-Scopes` header of an API call made with the token | `repo`, `read:org`; `workflow` only if changes may touch `.github/workflows/` | show the exact command: `gh auth refresh -h <host> -u <user> -s <missing scopes>`, then **Check again** |
| Gitea | probe calls; Gitea answers 403 `token does not have at least one of required scope(s): [...]` for a missing scope | `write:repository`, `write:issue`, `read:user`, `read:organization` | Gitea cannot add scopes to an existing token: create a new token in *Settings → Applications* with the listed scopes, then update the tea login (`tea login delete <name>` + `tea login add --token …`), then **Check again** |

Per repository, the app also checks the user's permission on that repo (push and
issue write) when the project is added.

## Projects

- Location: `$HOME/ls_projects/<owner>/<repo>/` (root configurable in Settings).
  Each change gets a worktree under `<repo>/.worktrees/<change-name>/`.
- Clone over HTTPS with the token passed per command; the stored remote URL holds
  no token.
- **Add project:** choose a connection → search the repositories that account can
  reach → pick → clone (reuse the folder if it exists with the same `origin`) →
  open the project.

## Project screen

- **Default view: the project board**, a task list grouped by state (below).
- ~~Chat replaces the board in the main area~~ → **the chat is a dialog**
  (see "Review screens: self-contained context", section 7). The board stays
  the base page of the project.
- The chat contains **widgets** that the orchestrator provides.

## Chat

- **One chat per project**, shared by every change of the project. There is no
  per-change chat.
- A message refers to a change with `@<change-name>`; the orchestrator gets that
  change's context.
- The change page has an **Ask about this change** action that switches to the
  chat with `@<change-name>` prefilled.

## Change page: the timeline

The change page is a **timeline of what actually happened**, not a fixed list
of phases. Each row is one **step**; loops and returns appear as new rows, so
the history is never overwritten. Below the last real step, the **expected
remaining steps** are shown muted, derived from the current state.

```text
(example layout)
per-ip-cap  #12 · PR #30         normal · running        [Pause] [Session ▾]

✓ Shape        intent agreed                                      2d ago
✓ Define       3 requirements · 7 scenarios · approved by you     1d ago
✓ Plan         5 units · approved by you                          1d ago
● Build
   ✓ U1        implement → review → fix → re-review ✓             20h ago
   ✓ U2        implement → review ✓                               18h ago
✗ Define (2)   back: U3 needs a requirement change (question Q2)  16h ago
✓ Plan (2)     U3 amended · approved by you                       15h ago
● Build (2)
   ⚙ U3        implement · attempt 2 of 3                         now
   ⛔ U4        blocked: waits for U3
┄ Review                                                       expected
┄ Ship                                                         expected
```

- A row shows: the step, its outcome, who acted (worker role, agent, model, or
  the user for a gate), and when. A repeated phase carries its iteration number
  and the reason it was entered again.
- Unit steps (implement, review, fix, re-review, retry) nest under their build
  row, one line per unit, expandable to one row per step.
- **Every row expands** to its brief (what the actor was given), its report
  (what it returned), and its documents (spec delta, plan, receipts, findings,
  gate answer with notes).
- What waits for the user is marked on its row and opens its review screen.
- The timeline is built from recorded facts (steps, receipts, requests,
  answers); nothing in it is typed by hand.

## Chat widgets

A widget is a reference to a domain object (kind + id), not a copy of it. It
always renders the **current** state, updated live over SSE. The message text
around it already says what the state was when it was sent, so the widget shows
no "at send time" marker.

| Widget | Shows | Actions |
|---|---|---|
| Change | name, phase, unit progress, pending requests | open the change page |
| Request | one gate, question, stuck report, triage, amendment or decision | open its review screen |
| Worker | role, task or unit, state, short log tail | open the log, stop |
| Scout report | summary, affected capabilities | open the full report |
| Spec diff | the spec delta of a change | open the full diff |
| PR / CI | PR state, checks, new review comments | open on the forge |
| Issue | issue title, state, labels | open on the forge |

A widget whose object was deleted (for example, an abandoned change) shows that
state instead of disappearing.

## Project board (task list)

Not a kanban board. One list of changes, grouped by **phase**; no drag and drop.
A phase moves only through its gate or checks, so the board offers no way to move
one.

```text
(example layout)
ttdua/livespec                     [Board | Chat]            ● 2 waiting for you

▾ Not started (1)
    audit-log           ready                                  1d
▾ Define (1)
  ● per-ip-cap    #12   🚦 Define gate to review               3h
▾ Build (1)
  ● auth-refresh  #15   ⛔ U3 stuck · ⚙ 2 workers · units 3/5   20m
▾ Review (1)
    search-index  #18   ⚙ reviewer running                    5m
▾ Ship (1)
    rate-headers  #9    ⏳ CI running on PR #30               12m
▸ Closed (5)
```

**Not started** comes first (changes not started yet; Start lives there). Then
one group per phase kind of the pinned flow, in order (define, plan, build,
review, ship); an empty group is hidden. Then **Closed** (merged and abandoned
changes, folded by default), where each row shows its outcome, **Shipped** or
**Abandoned**. There is no separate Fixes group: a fix is a change without a
spec delta and moves through the same phases. Shapings have their own list.

Row: a dot when something waits for the user, change name, linked issues, one
status line (every pending item: what waits for the user, running workers, unit
progress, external waits), time since the last change. A click opens the change
dialog over the board. Inside a group, rows waiting for the user come first, then the most
recently updated.

## Review screens: shared rules

Every human request (gate, question, stuck report, amendment, triage, decision)
opens a review screen that follows these rules:

1. **Facts first.** What the application wrote (diffs, checks, receipts) comes
   first. The agent's **briefing** (summary, watch points, recommended choice,
   rationale) sits in its own area labelled as an agent recommendation.
2. Answer buttons stay fixed at the bottom. The recommended choice is marked but
   **never preselected**.
3. **Only the user's click is an answer.** No tool or agent output can answer.
4. **Live staleness.** If what the screen shows changes while it is open (new
   commit, edited document), the screen says "Content changed" at once and
   disables the answer buttons until the user reloads. An answer is also checked
   on submit against the version the user saw. **What is shown is what is
   answered:** the submit waits until the main view shows that version, and a
   Shaping approval carries the final names on screen.
5. Notes may include **inline comments** on spec or diff lines; they go to the
   worker together with the answer.
6. Keyboard shortcuts for the main actions; earlier answers to the same request
   can be viewed.

**Request changes** goes straight to the orchestrator, which dispatches the
worker to revise and asks again when done. The user sees only the next request.
The orchestrator asks in chat only when the notes are ambiguous or contradict
each other.

## Review screen: Define gate

Question for the user: **does the spec describe the behavior I want?**

Content:

| Part | Shows |
|---|---|
| What changes | the rendered proposal: problem, scope, out of scope |
| Spec changes | per capability, per requirement (below) |
| Capabilities and impact | new or modified capabilities, product impact |
| Glossary | new terms; approving the gate approves them |
| Checks | spec validation results |
| Briefing | watch points and the agent's recommendation (labelled) |

**Spec changes are shown by structure, not as a git diff (default).** Each
requirement is a block labelled **New**, **Changed** or **Removed**. A Changed
block expands to a word-level diff of that block. Scenarios are shown as
WHEN/THEN cards. A toggle shows the raw `spec.md` diff instead.

The gate always shows the **newest draft** and says so when the spec was edited
after the question was asked or after the answer.

Inline comments attach **by item** (a requirement, or a scenario by its name),
not to a line number, so they survive a revision of the file. A comment whose
item is gone stays listed, and comments of earlier rounds show at their item.

**UI quality bar:** friendly to a non-expert reader. Plain-language labels,
clear visual hierarchy (what changed stands out, unchanged context is muted),
progressive disclosure (details on demand), no internal ids in the main view.

## Review screen: Plan gate

Question for the user: **is this a sensible way to build it?**

**When it is asked.** Per project setting `planGate`:

- `always` (**default**): every plan comes to the user.
- `on-escalation`: a plan whose checks pass needs no approval, unless the plan
  exceeds a size limit (more than 8 units or 3 capabilities, when the phase
  names `size-limits`), a unit is tagged `security-review` or `data`, or the
  agent requested the gate. The gate
  then names each reason with the units.

The default lets the user learn how agents split work before trusting the
automatic mode.

**Content.** What needs attention (issues and reasons), the order of the units
when one depends on another, each unit (scenarios covered, dependencies,
outcome of `Verify` on the base; details: files, command, scenarios, output) and
the coverage of every scenario of the spec delta, gaps marked `Not covered`.

**What can be edited.** Difficulty, tags and build mode of each unit. A tag that
follows from the unit's files cannot be removed. The edits are stored with the
approval; with Request changes they go to the agent as comments on their units.

**What blocks the approval.** Every failing check except `size-limits`, which
approving accepts. Request changes stays possible. The gate shows the newest
plan and says when it changed after the question or the answer; a base run that
ends while it is open offers a Reload.

## Principle: structured data, derived state

Workflow data is stored as typed records in SQLite, not as markdown text. The UI
renders records; markdown is used only for free prose inside a record (a
proposal's problem statement, a note).

**State is derived, never typed in.** A state that follows from other records
is computed by the domain and shown automatically; nobody (user or agent) sets
it. Examples:

| Object | Derived state | From |
|---|---|---|
| Unit | `blocked` | a unit in `Depends` is not done |
| Unit | `ready` | every dependency done, plan locked, not started |
| Unit | `running` | start receipt recorded, no finish receipt after it, also when its findings are closed meanwhile |
| Unit | `stuck` | attempt cap reached and no stuck answer since |
| Unit | `done` | green finish receipt at a commit on the branch, no open finding and no round in progress |
| Unit | `reopened` | a review finding inside its `Files` after done |
| Change | phase | the latest valid gate result and checks |
| Change | waiting for user | at least one open human request |
| Change | coverage gaps | requirements or scenarios no unit covers |

Agents write facts (a receipt, a finding, a document field) through tools; the
domain derives states from facts.

## Ratings: different for changes and units

| Object | Rating | Values | Drives | Set by |
|---|---|---|---|---|
| Unit | difficulty | low, medium, high | worker model and thinking level (mapping in Settings), reviewers | main agent in `write_plan`, user can override on the plan gate |
| Unit | tags | security-review, data, frontend, ... | extra reviewers, plan gate escalation | main agent in `write_plan`, rules, user override |
| Change | priority | see open question | order in which the orchestrator gives worker slots to changes | open question |
| Change | size | derived: unit count, capabilities, files | shown only; size limits | derived |

## Starting a change

A change is created (by triage or from chat) **not started**. Nothing runs on it
until the user presses **Start** on the board or the change page. After Start,
the orchestrator drives it through the phases; gates still wait for the user.
The user can **Pause** a started change (no new worker is dispatched; running
workers finish their current task) and **Resume** it.

## Change priority

`urgent`, `high`, `normal` (default), `low`. Set by the user on the triage
screen or the change page. Among **started** changes, the orchestrator gives
free worker slots by priority, then by start time (earlier first). An `urgent`
change takes the next slot freed by a lower one; a running unit is never
interrupted.

## Change dependencies

A change may depend on other changes (`dependsOn`). One idea or issue can produce
several changes that depend on each other: triage may propose a split into
several changes with their dependencies, and the user approves the split on the
triage screen. A worker that discovers a missing dependency while working files
a request; the user approves adding it. Cycles are refused.

A dependency is satisfied when the change it points to is **done**: recorded
merged, after the main clone was updated. Until then the dependent change is
`blocked`.

How far `blocked` reaches is a project setting `dependencyBlock`:

- `start` (**default**): the dependent change cannot be started until every
  dependency is done. Its spec is always written on code that already has them.
- `build`: the dependent change can be started and go through define and plan in
  parallel; it stops as `blocked` before build. When the dependencies are done,
  its main agent merges the integration branch into the change branch and build
  continues; the branch is never rebased. If a dependency changes its spec after
  the dependent change's plan was approved, the dependent change goes back to
  define.

## Change status (derived)

Besides its phase, a change has one derived **status**, with every reason listed:

| Status | Meaning | Derived from |
|---|---|---|
| `blocked` | cannot start or continue | a change in `dependsOn` is not done; or a system problem (below) |
| `ready` | not started, every dependency done: the user can start it | not started, no blocker |
| `waiting-for-you` | started, an answer from the user is needed | an open human request (gate, question, stuck, amendment, decision) |
| `running` | started, at least one worker is working on it | a live worker session bound to the change |
| `waiting-external` | started, the forge must act | CI running, PR waiting for merge |
| `queued` | started, work is ready but no worker slot is free | ready work, no slot |
| `paused` | started, paused by the user | pause flag |
| `done` / `abandoned` | closed | change recorded merged / abandon action |

System problems that block: the project's connection lacks a permission, the
branch conflicts with the integration branch and needs a decision, the worktree
is missing or dirty outside any unit, a required tool is missing.

Precedence when several apply: `waiting-for-you` > `blocked` > `paused` >
`running` > `waiting-external` > `queued` > `ready`. The status line lists every
reason.

## Review screen: Triage

Question for the user: **what should this issue or idea become?**

| Part | Shows |
|---|---|
| Source | the issue (title, body, comments) or the chat excerpt |
| Scout report | summary, affected capabilities, related existing changes, open questions |
| Proposal | attach to an existing change · one new change · **split into several changes** · small fix · decline (with reason) |
| Proposed changes | per change: name, goal, priority, dependencies; a dependency graph when split |
| Briefing | the agent's recommendation (labelled) |

The user edits the proposal on the screen: rename, merge or split changes, edit
dependencies (cycles refused), set priorities. On approval the changes are
created **not started** (status `ready` or `blocked`).

**Forge after triage.** The issue gets the label of every change it maps to
(`livespec:<change-name>`, created when missing) and **one** comment listing the
changes in dependency order. No sub-issues are created. After a merge the
application closes the issue with one comment when every other linked change is
merged or abandoned; until then it stays open without a comment. A decline adds
one comment with the reason and leaves the issue open for the user.

## Review screen: Shaping review

Question for the user: **is this the right set of changes?**

Content: the user's decisions, each proposed change (intent, scope, out of
scope, constraints, open questions, affected items, covered issues,
dependencies), amendments or the reason for no change, findings with their
evidence, and a dependency graph.

Editable while the review is open: the **name, priority and dependencies** of
each proposed change, plus one comment per change. The other texts are read
only. An invalid or repeated name or a dependency cycle stops the approval.
Request changes sends the edits to the Shaping agent as comments.

## Other review screens

| Screen | Question for the user | Main content | Choices |
|---|---|---|---|
| Question | what does the agent need to know? | the question, blocking or not, 2–4 candidate answers with descriptions | a candidate · write my own · answer later (non-blocking) |
| Stuck | how do we get past this? | the stuck unit, attempt history with failure output, the agent's hypothesis, 2–3 options | choose an option (restarts the attempt budget) · dismiss (does not restart it) |
| Amendment | may a locked unit change? | old and new unit side by side, affected dependent units | approve · reject |
| New dependency | add this dependency? | the change, the reason, the dependency graph after adding it | add · refuse |

## Review screen: Ship gate and merge

Ship gate content: durable docs table, review summary (disputed and rebutted
findings with the verifier's reason, follow-ups), the full diff, CI state.
Follow-ups can be turned into forge issues with one action.

After the ship gate is approved, the application pushes the branch and opens the
PR, or updates the open one. **Merge happens in the app** (rules in
[01-workflow.md](01-workflow.md#ship-pr-and-merge)):

- Merge method is always **squash**.
- When the PR has CI checks, the **Merge** button appears only when every
  required check has passed, or every check when none is marked required.
- When the PR still has no CI check 2 minutes after the push (for example,
  before the project has CI), the button appears with a **warning** that
  nothing was checked by CI.
- Merging cannot be undone, so the button asks for a separate confirmation.
- After the merge the application updates the main clone, records the change
  merged, deletes the branch and worktrees (unmerged local work is kept) and
  closes, with one comment, each linked issue whose other changes are all merged
  or abandoned.

## Notifications

Attention stays inside the web app. The tab title and the waiting-for-you badge
carry the count of requests that need the user's answer, live, without a reload.
**Only items that need the user's answer** count (gates, questions, stuck
reports, amendments, triage, new dependencies). Finished workers or passing CI
change nothing there. No native dialog, desktop notification or browser
notification: the workbench sends none (owner decision, 2026-12-28, #453).

## Durable docs (project knowledge)

The durable docs pi-livespec keeps under `specs/`:

| Doc | Content |
|---|---|
| Capability specs | requirements, scenarios, `paths` (code each capability owns) |
| Product | what the product is, who it serves, main flows |
| Glossary | shared terms |
| Constraints | the quality bar every change respects |
| Decisions | architecture decision records, with status |

**Source of truth: SQLite.** The durable docs are structured records in SQLite,
versioned. The files under `specs/` in the repository are an **export**,
generated by the application. (This supersedes D3 in the overview.)

- **Init:** adding a project creates the starting records; the first export goes
  out with the project setup PR.
- **During a change:** agents never edit `specs/` files. They write a
  **draft delta** of records through livespec tools (add, change or remove a
  requirement or scenario, add a glossary term, add a decision, edit product or
  constraints). The review screens show the delta from these records.
- **With the PR:** on every push the application renders the change's draft
  delta over the current living docs into `specs/` files and commits them on the
  change branch, so the spec delta is part of the pull request diff and readable
  on the forge.
- **On merge:** the draft delta becomes the new version of the living docs in
  SQLite.
- Rendering is deterministic (same records, same bytes), so a re-export without
  record changes produces no diff.

**Projects view: Specs.** A third view next to Board and Chat: capabilities
(structured requirements and scenarios, owned paths, history of changes that
touched each), product, constraints, glossary (searchable table), decisions
(list with status). Each item shows "being changed by <change>" when a started
change has a draft delta for it.

**Concurrent edits to the same doc item.** Project setting `specConcurrency`:

- `lock` (**default**): an item can be in the draft delta of only one started
  change at a time. The lock is taken when a change first writes a delta for the
  item and released when that change is merged or abandoned. A tool call that
  writes a delta for an item locked by another change is refused, and the change
  becomes `blocked` with the reason "spec item locked by <change>".
  Lock granularity: one requirement (with its scenarios); a whole capability for
  a capability rename or removal; one glossary term; one decision; the whole
  product doc; the whole constraints doc. Adding a new requirement locks only
  the new item.
- `detect`: no lock. Each delta records the version of the item it was based on.
  When another change merges a newer version first, the change becomes
  `blocked` with the reason "spec conflict"; an author worker proposes a merged
  delta, and the user reviews it again on the Define gate.

## Watching workers

- **Change dialog, Sessions:** one row per session of the change with its label
  and state. Opening a row opens the session dialog: agent and model, run time,
  and the live activity: agent messages, tool calls, edited files with diffs,
  command output. The activity is live over the dialog stack's one stream, not a
  stream of its own.
- **Chat:** the Worker widget shows a short version of the same.
- **Stop:** the user can stop a worker. A stop does not count as a failed
  attempt; the task goes back to the queue and the orchestrator dispatches it
  again.
- **No direct messages to workers.** Every instruction goes through the
  orchestrator in the project chat; the orchestrator decides to stop a worker or
  pass the instruction on. This keeps one line of conversation and an
  orchestrator that always knows what changed.

## Project settings (so far)

| Setting | Default | Other values |
|---|---|---|
| connection | the account chosen when the project was added | another connected account |
| `planGate` | `always` | `on-escalation` |
| `dependencyBlock` | `start` | `build` |
| `specConcurrency` | `lock` | `detect` |
| difficulty → model | low: fast model, medium: default model, high: strongest model, high thinking | custom mapping |

## Review screens: self-contained context (decided direction, layouts are examples)

**Rule: a request must be answerable without leaving the screen.** The user
should never see a question and wonder where to find the information behind it.

### 1. Required context, enforced by the application

A request tool refuses a request whose required context is missing; the agent
must fix it before the user sees anything. Every request carries:

| Field | Content | Written by |
|---|---|---|
| The ask | one line: what the user must decide | agent |
| Why now | what is blocked or waiting on the answer; what the agent does meanwhile | agent + application (blocked items are derived) |
| Where | the step on the timeline that raised it (phase, unit, attempt, session) | application |
| Evidence | references to the items the ask is about (requirements, units, files and lines, logs, findings, issues, earlier answers); at least one | agent, validated by the application (each reference must resolve) |
| Options | each with **what happens if chosen**: effect on the change, rework, and what the agent does next | agent for the description, application for the derived effects (units reopened, gates to repeat) |
| If not answered | blocking or not; what happens on "answer later" | application |

Every claim in the agent's briefing links to an evidence reference; a claim
without one is shown as unsupported.

### 2. Common screen structure

```text
(example layout)
┌──────────────────────────────────────────────────────────────────────────┐
│ ❓ Question · per-ip-cap · Build · U3 · asked 12m ago · blocking         │
│ Which header should be trusted for the client IP?                        │
├───────────────────────────────────────────┬──────────────────────────────┤
│ WHY NOW                                   │ RELATED                      │
│ U3 cannot finish; U1, U2 continue.        │ ▾ Spec                       │
│                                           │   Per-IP cap                 │
│ EVIDENCE                                  │ ▾ Work                       │
│ [Per-IP cap] [U3] [#12]                   │   per-ip-cap                 │
│                                           │   U3 Read client IP          │
│ AGENT BRIEFING (advice, not a decision)   │ ▾ Code                       │
│ Nginx sets X-Real-IP [Per-IP cap]         │   None                       │
│ X-Forwarded-For can be spoofed            │ ▾ Review                     │
│   (unsupported)                           │   None                       │
│                                           │ ▾ Origin                     │
│ DISCUSSION (does not answer)              │   Issue #12                  │
│ > why not use the socket address?         │ ▾ History                    │
│ < behind Nginx it is always 127.0.0.1 …   │   None                       │
├───────────────────────────────────────────┤                              │
│ ○ X-Real-IP (recommended) → U3 uses it    │                              │
│ ○ X-Forwarded-For → U3 …                  │                              │
│ ○ Write my own answer                     │                              │
│ Notes [                       ]           │                              │
│ If not answered: U3 stays blocked         │                              │
│                          [Submit answer]  │                              │
└───────────────────────────────────────────┴──────────────────────────────┘
```

- **Evidence:** every reference as a chip; a click opens that item's own dialog
  on top (section 5), and closing it returns to the request as it was.
- **Answer later** is offered on a non-blocking question only. A blocking
  question says what stays blocked instead.
- **Discuss:** the user can ask the agent about the request in place. The
  question is an Input to the session that asked; the reply appears here. It
  never answers the request.
- **Options:** each shows its consequences; derived effects (units reopened,
  gates to repeat) are computed by the application.
- **History:** earlier rounds of the same request (previous answers and notes)
  are a folded row at the top.

### 3. Per-screen content

| Screen | The ask | Context always shown | Main view |
|---|---|---|---|
| **Shaping review** | approve these changes? | sources (issues, messages), related issues found, findings with evidence and status, the user's decisions from the discussion | per proposed change: intent, scope, out of scope, affected requirements, priority, dependencies (graph); editable |
| **Define gate** | is this the right behavior? | shaping brief, related issues, current version of each affected capability, decisions and constraints that apply, glossary | structured spec delta (New / Changed / Removed blocks, WHEN/THEN cards); inline comments per requirement or scenario; toggle raw `spec.md` diff |
| **Plan gate** | is this a sensible way to build it? | coverage of the approved spec delta, base run per unit, what needs attention | unit table, dependency graph, coverage matrix (gaps highlighted); difficulty, tags, build mode editable |
| **Question** | the question | as in section 2 | candidates with consequences |
| **Stuck** | which way out? | the unit contract, every attempt with its diff and failing output, Verify command, the agent's hypothesis, related findings | 2–3 options with consequences; attempt budget shown |
| **Amendment** | may this locked unit change? | why (the finding, question or discovery that caused it), dependent units | old vs new unit side by side; effect on dependents |
| **New dependency** | add this dependency? | what was discovered, where (unit, file), the other change's state | dependency graph before and after; effect on start and build |
| **Scope decision** | amend this change or open a new one? | the user's message, classification and its reason, approved requirements it touches, change progress | the options with their cost (units reopened, gates repeated) |
| **Ship gate** | ready to publish? | review rounds with findings (fixed, disputed with the verifier's reason, rebutted, follow-ups), CI checks, durable docs table | full diff by file, spec diff, PR description preview; follow-ups can become issues |

### 4. Notifications and chat carry the ask

The chat widget and the waiting-for-you list show **the ask line and the "why now"
line**, so the user knows what it is about before opening the review screen.

### 5. Dialog stack (decided; supersedes the peek panel)

Everything the user interacts with about a request opens as a **dialog** over
the current view (board, chat, change page), and every item opened from a
dialog opens as **another dialog stacked on top**. Nothing navigates away.

- **Review screens are dialogs**: a gate, question, stuck report, etc. opens as
  a dialog from the waiting list, the chat, the board or the change page.
- **Every reference opens a stacked dialog**: requirement, unit, file excerpt,
  log, diff, finding, earlier answer, issue, Shaping, another change. Items
  inside that dialog open further dialogs the same way.
- **Stack navigation:** a breadcrumb at the top of the stack shows every open
  dialog (`Q2 › Unit U3 › client-ip.ts:12`); clicking a crumb returns to it and
  closes the ones above. `Esc` closes the top dialog only. Lower dialogs stay
  visible, dimmed, at a small offset.
- **State is kept** in every dialog of the stack: scroll position, expanded
  rows, the selected option, notes and inline comments written so far. Closing
  the dialogs above returns to the request exactly as it was.
- **A draft answer survives closing.** If the request dialog itself is closed
  before submitting, its draft (choice, notes, comments) is saved and restored
  the next time it is opened.
- **Live content.** A dialog showing an item that changes (for example the unit
  reopened while the user reads) shows "Content changed" and a reload action;
  the request dialog disables its answer buttons as the shared rules say.
- **Deep links.** Every dialog stack has a URL, so it can be reopened and shared
  between tabs.

### 6. One dialog layout for every item (decided)

Every item kind (request, change, Shaping, unit, requirement, capability,
finding, file excerpt, log, issue, PR, session, ...) has **its own dialog**, and
every dialog uses the **same two-panel layout**:

```text
(example layout)
┌──────────────────────────────────────────────┬─────────────────────────┐
│ MAIN PANEL                                   │ RELATED                 │
│ the item itself: its content and its actions │ ▾ Spec                  │
│ (for a request: the ask, why now, briefing,  │   Per-IP cap            │
│  discuss, options and the answer form)       │   Client IP scenario    │
│                                              │ ▾ Work                  │
│                                              │   U3 Read client IP     │
│                                              │   U3 attempt 1 (failed) │
│                                              │ ▾ Code                  │
│                                              │   client-ip.ts:12       │
│                                              │ ▾ Origin                │
│                                              │   Shaping per-ip-limits │
│                                              │   Issue #12             │
└──────────────────────────────────────────────┴─────────────────────────┘
```

- **Main panel (left):** the item itself, in the layout of its kind (a unit shows
  its contract, state and attempts; a requirement its text and scenarios; a file
  excerpt the highlighted lines; a request its ask and answer form).
- **Related panel (right):** the items linked to it, **grouped by relation**
  (for example Spec, Work, Code, Review, Origin, History). Each row shows kind,
  title and current state. Groups are fixed per item kind so the same
  information is always in the same place.
- **A click on a related item opens that item's own dialog**, with the same
  two-panel layout, on top. That dialog's related items open further dialogs,
  without limit.
- **Every dialog is independent:** it has its own state and actions, works the
  same whichever dialog it was opened from, and can be closed without affecting
  the others. The stack only records the order in which they were opened
  (breadcrumb, `Esc` closes the top one); the request dialog keeps its draft
  answer while others are open on top.
- References inside the main panel text (chips in a briefing, links in a
  message) open dialogs the same way.

Related groups per kind (first proposal):

| Item | Related groups |
|---|---|
| Request | Spec (requirements, capabilities, scenarios, documents) · Work (changes, units, sessions) · Code (pull requests) · Review (findings) · Origin (Shapings, issues) · History (cited requests, earlier rounds) |
| Change | Spec delta · Units · Requests (open first) · Review · Sessions · Origin · Dependencies (depends on, depended on by) · Cost |
| Shaping | Sources · Related issues · Findings · Sessions · Changes |
| Session | Change or Shaping it works for |
| Unit | Covers (requirements, scenarios) · Depends · Attempts and receipts · Files · Findings · Requests |
| Requirement | Capability · Scenarios · Units covering it · Changes that touched it · Open deltas or locks |
| Finding | Location (file, unit) · Verifier verdict · Rebuttal · Resulting request or reopened unit |

The groups above are a first proposal; each dialog's groups are settled when it
is implemented. Settled: **Request** (all six groups, always in this order; an
empty one reads `None`).

### 7. The project chat is a dialog (decided)

The project chat follows the same two-panel dialog layout:

- **Main panel:** the conversation with the orchestrator, its threads (one per
  change or Shaping), inline widgets, and the message box with `@` references.
- **Related panel**, live:
  - **Waiting for you:** open requests of the project (ask line, why now);
  - **Running now:** started changes and Shapings with their status line;
  - **In this conversation:** every item referenced in the visible messages,
    grouped by kind (changes, Shapings, requirements, units, issues, ...).
- A click on any item (related panel, widget or reference chip) opens that
  item's dialog on top; closing it returns to the chat as it was (scroll
  position, draft message).
- The chat opens from the project's board, from any dialog, and with a keyboard
  shortcut; it keeps its state while closed.

## Usage and metrics (proposal, modelled on t3code's Usage page)

Reference: t3code Usage (`t3.codes/docs/usage`; PRs #5743, #28952): tokens,
cache hit rate, API-equivalent cost estimate and subscription limits across
agents; 24h / 7d / 30d / 90d windows; Cost / Tokens / Limits views; stacked
daily chart by provider; per-provider and per-model breakdown; custom model
prices and model aliasing ("Map to"); model filter; coverage notes for partial
or stale data; keyboard shortcuts.

**Source of data.** Unlike t3code, which scans each agent's local history, the
workbench records usage itself: every session step stores model, agent, input,
output, cache read and cache write tokens, effort and duration, attributed to
its project, Shaping or change, unit, role and session. pi reports usage over
ACP (and pi-acp forwards `get_session_stats`); the orchestrator's usage comes
from pi-durable (`pi.usage`); decider calls (Jev) are recorded too.

**Views (app-level page, also filtered per project and per change):**

| View | Shows |
|---|---|
| Cost | API-equivalent estimate (not a bill), stacked daily chart, totals, cache savings |
| Tokens | uncached input, output, cache read, cache write; cache hit rate |
| Limits | subscription quotas of the connected agents where they report them |
| Breakdown | by provider, agent, model, tier, role, project, change, phase |

**Workbench-specific metrics** (what t3code cannot show, because it has no
workflow):

| Metric | Why it matters |
|---|---|
| cost per change, per merged change, per phase | what a feature costs end to end |
| cost per unit and per fix-loop round | where rework spends money |
| first-attempt green rate, rounds per unit, stuck count, findings per review, per model and tier | model quality on real work; input to the decider's model scores |
| cache hit rate per session kind and model; cache lost after effort changes | the cache rules working or not |
| decider: answers vs fallbacks, latency, which entry answered | Jev health |
| tier mix vs the project mode's target | mode working as intended |
| time per phase, time waiting for the user | where the flow stalls |

**Prices.** Model prices come from pi's registry (input, output, cache read,
cache write per million tokens); the user can set or override a price and map
an alias model id onto another model, as in t3code. Unpriced models are shown
as such, never as zero.

**Retention.** Usage records are kept 92 days by default (setting), as t3code.

Decided: the **Limits** view (subscription quotas read per provider) is after
v1; v1 has Cost, Tokens, Breakdown and the workflow metrics. The **change
dialog** has a "Cost" group in its related panel: total so far, per phase and
per unit, cache hit rate.
