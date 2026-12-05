# livespec workbench — workflow (DRAFT, needs the user's review)

Status: draft. This is the part the user asked to review before it becomes
OpenSpec. It adapts the pi-livespec workflow
(`pi-livespec/README.md`, `pi-livespec/openspec/specs/`) to the workbench:
state in SQLite, human answers on review screens, an orchestrator that only
coordinates, and workers that do the work.

Each section ends with **Review notes**: points where the draft deliberately
differs from pi-livespec, or where a choice is still open.

## 1. Actors

| Actor | What it is | What it may do |
|---|---|---|
| **User** | you, in the web UI | chat with the orchestrator, pick issues, answer every human request, merge pull requests on the forge |
| **Orchestrator** | pi-durable agent, one conversation per project | talk to the user, triage issues, create and move changes, dispatch workers, read results. Livespec tools only: no bash, edit, read |
| **Worker** | a coding agent session over ACP, started for one role and one task | the work of its role, with the tools of its role (below) |
| **Application** | the workbench itself | enforce the flow, run `Verify` commands, record evidence, push branches, write to the forge |

Worker roles:

| Role | Job | Tools |
|---|---|---|
| `scout` | investigate an issue or a question in the codebase; read-only | read, search; livespec: read change, report findings |
| `author` | write the proposal, design, spec delta and unit plan | read, search, edit limited to `specs/` and the change documents; livespec: write documents, ask a question |
| `implementer` | build one unit | read, edit, bash; livespec: `unit_start`, `unit_finish`, ask a question, report stuck |
| `reviewer` | review the change diff (whole change, security, performance, tests by tags) | read, search, bash (read-only intent); livespec: report findings |
| `verifier` | check reviewer findings with fresh evidence | read, bash; livespec: confirm or dispute a finding |

Only the application pushes and writes to the forge (D8).

**Review notes**

- R1.1 pi-livespec could run every role inline in one session. Here every role
  is a worker; the orchestrator never does a role's work itself.
- R1.2 For pi, role tools are enforced with `--tools`. For other ACP agents only
  the livespec MCP tools are enforced; their built-in tools are whatever the
  agent offers.

## 2. The flow at a glance

```text
 issue / chat
      │  orchestrator: dispatch scout, then triage
      ▼
   shape ──► define ──[Define gate]──► plan ──[Plan gate]──► build ──► review ──► ship ──[Ship gate]──► close
                ▲                         ▲                    │  ▲       │                 │
                │                         │       unit attempts│  └rebuild┘   PR feedback    │
                └──── spec changed after the plan is locked ───┴──────────────────────────────┘
```

One change = one branch `livespec/<name>` = one worktree = one pull request.
Phases and gates come from a flow pack (YAML), as in pi-livespec.

The board shows changes as cards in columns by phase, plus a **Waiting for
you** lane that collects every pending human request across changes.

## 3. Intake: from an issue or a chat to a change

1. In the project chat the user opens the **Issues** dialog: the open issues of
   the repository, with a filter and the label `livespec:*` shown when an issue
   is already triaged. The user picks one or more and sends them, optionally
   with a message. The user can also just describe the work in chat.
2. The orchestrator dispatches a `scout` with the issue text (and comments) and
   the project context. The scout returns: a summary, affected capabilities,
   related existing changes, size estimate, open questions.
3. The orchestrator proposes a **triage**: attach to an existing change, create
   a new change (name + intent), treat as a **small fix**, or decline (with a
   reason). This is a human request of kind `triage` (screen 6.1).
4. After the user's answer, the application:
   - creates or updates the change (and its worktree when it is created);
   - comments once on the issue: the decision, the change name, and a link-free
     summary (the workbench is local, so no links to it);
   - adds the label `livespec:<change-name>` (or `livespec:fix`), creating the
     label when missing.

**Review notes**

- R3.1 The triage answer is a human request so nothing is posted to the issue
  without the user. Alternative: the orchestrator decides alone and the user
  only sees the result. Which one?
- R3.2 One issue may map to one change; one change may collect several issues.

## 4. Phases

### shape — clarify the intent

- **Who:** the orchestrator, in chat with the user. It may dispatch a scout.
- **Output:** the change's intent, scope and out-of-scope; whether it is too big
  for one change.
- **Ends:** self gate (checks only): intent and scope present.

### define — what behavior, exactly

- **Who:** an `author` worker on the change worktree.
- **Writes:** the change documents (stored in SQLite): `Capabilities`,
  `Product impact`, `What changes`, `Design`; and the spec delta in
  `specs/<capability>/spec.md` on the branch (requirements with SHALL/MUST,
  scenarios WHEN/THEN).
- **Questions** the author cannot answer become `question` requests (screen 6.4).
  A blocking question keeps every gate closed.
- **Checks:** spec format valid, every new requirement has a scenario,
  capabilities match the diff, product impact stated, glossary terms defined.
- **Ends:** **Define gate**, human (screen 6.2).

### plan — how to build it

- **Who:** an `author` worker.
- **Writes:** units. Each unit: id, title, `Covers` (requirements),
  `Scenarios`, `Files`, `Depends`, `Verify` (one command), and
  `Difficulty`/`Tags` set by rules.
- **Checks:** every requirement and scenario covered; `Files` of parallel units
  disjoint; size limits (8 units, 3 capabilities); `verify-red-on-base`: the
  application runs every `Verify` on `Base` in a temporary worktree and a normal
  unit must fail there.
- **Ends:** **Plan gate**. Self by default; escalates to the user when a
  waivable check fails, the plan review found a critical issue, or a unit is
  tagged `security`/`migration` (screen 6.3). Approval locks each unit's digest.

### build — one unit at a time (or parallel lanes)

- **Who:** `implementer` workers, one per unit; units whose `Files` are disjoint
  and whose dependencies are done may run in parallel (concurrency limit in
  settings).
- **Loop per unit:**
  1. `unit_start` — the application checks the worktree is clean and the
     dependencies are done, runs `Verify`, and records a start receipt. It must
     be **red**.
  2. The implementer writes the test and the code within `Files` and commits
     (trailer `Livespec-Unit: U<n>`).
  3. `unit_finish` — the application runs `Verify` again. **Green** → receipt
     with both SHAs and exit codes; the unit is done. Not green → one attempt.
- **Caps:** 3 failed attempts, or 2 identical failures in a row → the unit is
  blocked and the implementer files a **stuck report** (screen 6.5).
- **Amendment:** changing a locked unit needs an **amendment** request
  (screen 6.6).
- **Push and draft PR:** after the first unit is done the application pushes the
  branch and opens a **draft pull request** whose description follows the
  project template (section 5). Later pushes happen after each finished unit.

### review — independent check

- **Who:** `reviewer` workers (whole change always; security, performance and
  tests by tags), then a `verifier` that confirms or disputes each finding.
- **Routing:**
  - finding inside a unit's `Files` → that unit is reopened, back to build;
  - finding needing a decision → question;
  - out-of-scope finding → follow-up, never blocks;
  - lowered standards (added skip/only, ignored type errors, deleted test) →
    always critical.
- **Forge:** findings are posted as review comments on the pull request.
- **Ends:** self gate: the latest review round ran at the current `HEAD` and
  left no blocking finding. After 3 rounds with blocking findings → stuck report.

### ship — ready to publish

- **Who:** an `author` worker fills the **Durable docs** table (spec, product,
  glossary, constraints, decisions: updated or why not needed).
- **Ends:** **Ship gate**, human (screen 6.7). After approval the application
  pushes the reviewed commit, marks the pull request ready and requests the
  configured reviewers.
- **PR feedback:** review comments from people with write access and failing CI
  are read when the user opens the change or on a periodic refresh while the app
  runs; they send the change back to build (unit finding) or review.

### close

- **Who:** the user merges the pull request on the forge. The application sees
  the merge, comments a summary on the linked issues, and closes the change.
- **Abandon:** the user can abandon a change from its page (reason required);
  the application closes the draft pull request and comments on the issues.

**Review notes**

- R4.1 Change documents (proposal, design) live in SQLite, not in the issue
  body. The pull request description carries a rendered summary. Agree?
- R4.2 Should `shape` be a separate phase, or folded into intake + define?
- R4.3 Plan gate: always human, or self with escalation as in pi-livespec?
- R4.4 Keep the parallel lanes in v1, or one unit at a time first?

## 5. Forge surface

| Event | Forge write |
|---|---|
| issue triaged | one comment + label `livespec:<change>` |
| first unit done | push branch, open draft PR with the standard description |
| each unit done | push; update the PR description's unit checklist |
| review round | review comments on the PR (one per finding), one summary review |
| ship approved | PR marked ready, reviewers requested |
| merged | summary comment on linked issues |
| abandoned | PR closed, comment on linked issues |

Standard PR description (template, overridable per project):
summary, linked issues (`Refs #n`), what changes, spec changes, units checklist
with verify evidence, durable docs table, test result.

No workflow state is read back from the forge except: open issues (intake),
PR review comments and checks (feedback), and merge state (close).

## 6. Human requests and their screens

Every request: kind, change, phase, the facts written by the application, a
**briefing** written by the agent (summary, watch points, recommended choice,
rationale; shown as advisory), and the choices. The answer comes only from a
click in the UI; no tool has an answer parameter. An answer is checked against
what the user saw (same `HEAD`, same documents); if anything moved, the answer
is recorded as superseded and the agent must ask again.

Every screen: facts first, briefing in a labelled side panel, choices at the
bottom with the recommended one marked, notes field, keyboard shortcuts.

### 6.1 Triage
Issue text and comments, scout report, proposed outcome (attach / new change /
small fix / decline). Choices: accept, pick another outcome, edit the name,
decline.

### 6.2 Define gate — "is this the right behavior?"
Tabs: **What changes** (rendered proposal), **Spec diff** (side-by-side per
capability, requirements and scenarios highlighted), **Capabilities and
product impact**, **Glossary** (new terms). Inline comments on any requirement
or scenario line. Choices: approve, approve with notes, request changes (notes
required, inline comments included), dismiss.

### 6.3 Plan gate — "is this the right way to build it?"
Unit table (id, title, Covers, Files, Depends, Verify, Difficulty, Tags), a
dependency graph, a coverage matrix (requirements × units), red-on-base
results, failing waivable checks. Difficulty and Tags editable inline.
Choices: approve, waive (when a waivable check fails), request changes, dismiss.

### 6.4 Question
Question text, blocking or not, 2–4 candidate answers with descriptions, the
recommended one. Choices: a candidate, write my own answer, answer later
(non-blocking).

### 6.5 Stuck report
Where it stopped, what was tried (attempt history with failure output),
hypothesis, 2–3 options. Choose one option; dismiss does not lift the cap.

### 6.6 Amendment
Old unit vs new unit diff, affected dependents. Answered like the plan gate.

### 6.7 Ship gate — "is this ready to publish?"
Durable docs table, review summary (disputed and rebutted findings with the
verifier's reason, follow-ups), full diff with the PR link, CI state.
Choices: approve, request changes, dismiss. Follow-ups can be turned into forge
issues from this screen.

### 6.8 Decision
A rule could not decide; choose one of its options.

From the chat, the user can open any of these screens as a dialog; the board's
**Waiting for you** lane and a badge in the header list them all.

**Review notes**

- R6.1 Inline comments on spec lines (6.2) are new compared to pi-livespec;
  they are sent to the author worker with the request-changes notes.
- R6.2 Notifications when a request arrives: browser notification only, or also
  a macOS/Linux desktop notification from the binary?

## 7. Small-fix lane

For a typo, a bug that restores specified behavior, or a tiny refactor. No
gate, no unit.

1. Triage outcome **small fix** (or the user asks in chat).
2. The application creates `fix/<slug>` in a worktree; an `implementer` worker
   edits and commits.
3. Lane rule on the diff: at most 3 files and 100 changed lines, no added or
   removed requirement or scenario, no new capability, no edit to constraints
   or decisions. Over the limit → the fix is turned into a change (commits kept).
4. The application runs the project test command; it must pass. Then it pushes
   and opens one pull request (standard description, test result).
5. The user reviews and merges on the forge.

## 8. Loops and caps

| Loop | Cap | On reaching it |
|---|---|---|
| unit attempts | 3 (or 2 identical failures) | stuck report |
| review rounds | 3 | stuck report |
| change iterations (spec changed after the plan lock) | 3 | stuck report; every gate refuses until answered |

A choice on a stuck report restarts the budget; dismiss does not.

## 9. Project setup

Adding a project: pick a local repository; the application detects the forge
from `origin`, checks the token (`gh auth token` or a Gitea token stored in the
OS keychain), the integration branch and the test command. If `specs/` is
missing it creates `specs/product.md`, `glossary.md`, `constraints.md`,
`decisions/` on a setup branch, and the orchestrator asks the user to review
them in chat.

## 10. Not carried over from pi-livespec (v1)

- Git ledger, forge comment markers, `/livespec` slash commands, reactions,
  quiet period, approver adapter chain.
- Phase card and routing note injection (the orchestrator gets state through
  tools; workers get a task packet).
- Initiatives, discovered dependencies, drift audit, OpenSpec migration — later.

## Open questions

1. R3.1 — triage as a human request, or orchestrator decides alone?
2. R4.1 — change documents in SQLite, rendered into the PR description?
3. R4.2 — keep `shape` as a phase?
4. R4.3 — plan gate always human?
5. R4.4 — parallel lanes in v1?
6. R6.2 — desktop notifications?
