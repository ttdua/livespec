---
title: livespec workbench — workflow
summary: The complete v1 workflow, consolidated from the decisions in 10-user-and-web-ui.md and 20-agents.md, for the user's review.
---

Status: **draft for review** (rewrite of the first draft). Once approved it
becomes the basis of the OpenSpec changes. Details and the reasoning behind each
rule are in [10-user-and-web-ui.md](10-user-and-web-ui.md) and
[20-agents.md](20-agents.md); this file is the single place to read the flow.

**This file covers:** who acts, how work enters (Shaping), the change lifecycle,
human requests, messages and Inputs, the forge, and v1 scope. **Not covered:**
the data model (next step: workflow-core), screen layouts (mockups later).

## 1. Actors

| Actor | One per | Runs as | Tools | Job |
|---|---|---|---|---|
| **User** | — | web UI | — | chat, answer every request, Start changes, merge |
| **Orchestrator** | project | pi-durable conversation | livespec tools only (no bash, edit, read) | the project chat: answer from records, run commands, route messages, open Shapings. Never reads code, plans or rewrites messages |
| **Shaping agent** | Shaping | coding agent over ACP | read-only + livespec shaping tools | investigate, verify, discuss with the user, write the shaping brief |
| **Main agent** | change (one main session) | coding agent over ACP, pi by default | its own tools + livespec main tools | define and plan itself; build inline or through subagents; dispatch reviewers; request gates |
| **Subagent** | dispatch | coding agent over ACP, fresh context | role tools + livespec child tools | `scout`, `implementer`, `reviewer`, `verifier` |
| **Application** | — | the workbench | — | owns state and evidence (runs `Verify`), enforces the flow, pushes, writes to the forge, exports `specs/` |

Agents never hold forge credentials and never push; only the application does.

## 2. The big picture

```text
issue / idea / message
        │ orchestrator routes
        ▼
   SHAPING ──[Shaping review]──► changes created (not started)
                                        │ user presses Start
                                        ▼
   define ──[Define gate]──► plan ──[Plan gate]──► build ──► review ──► ship ──[Ship gate]──► merge (in app)
      ▲                         ▲                   │  ▲        │
      └── scope rule: correction┘     unit attempts └──┘ rebuild┘
```

## 3. Principles

1. **Nobody waits inside a call.** Agents file requests and reports, then keep
   working on what does not depend on the answer, or end their turn. Answers,
   messages, CI and finished `Verify` runs arrive later as **Inputs**.
2. **The application enforces the flow.** Every livespec tool call is checked
   against current state; a tool the state does not allow is refused with the
   reason. No agent can approve, skip a gate or move a phase.
3. **State is derived from recorded facts.** Agents record facts (documents,
   receipts, findings, reports); the domain derives every status. Nobody types a
   status.
4. **Store first, act after.** Every decision, Input and effect is stored before
   it is performed, with retries; a restart loses and duplicates nothing.
5. **Structured data.** Workflow data and durable docs are typed records in
   SQLite; markdown only for prose inside a record.
6. **Least attention.** The user is notified only when an answer is needed.

## 4. Shaping: how work enters

An issue, a PR of a change, or an idea never becomes a change directly. New work
goes through a **Shaping**: a read-only investigation and conversation that
ends with a **shaping brief** the user approves.

1. **Open.** The orchestrator opens a Shaping (or adds to an open one the
   references point to). A Shaping runs at once: no Start, no priority; a limit
   on concurrent shaping sessions applies.
2. **Investigate and verify.** The shaping agent first **searches the
   repository's issues** (open and recently closed) for related ones and reads
   them as context; then it reads the sources, checks each claim against code,
   history and the living docs (scouts for wide surveys) and records
   **findings with evidence**. Related issues found this way are listed in the
   brief with the reason they relate.
3. **Discuss.** One concrete question at a time, in the Shaping's own thread.
   The user can add sources at any time.
4. **Brief.** Sources, findings, the user's decisions in their words, the
   proposed outcome, and per proposed change: name, intent, scope, out of scope,
   affected capabilities and requirements, applicable constraints and decisions,
   open questions for define, priority, `dependsOn`.
5. **Shaping review** (screen). Outcomes: new changes (one idea may become
   several dependent changes) · adjust an existing change (by the scope rule,
   §7) · small fix · no change.
6. **On approval** the application creates the changes **not started**, each
   with its **context package** (its part of the brief), and writes the forge
   effects (§9): related issues get the change's label and one comment; **a
   change with no related issue gets a new issue** (title from the change's
   intent, body a short summary of problem, scope and out of scope, label
   `livespec:<change>`). The issue is created once and not kept in sync; it gets
   a comment only when the change merges or is abandoned.

**Issues in Shaping.** An issue with `livespec:<change>` labels starts from its
linked changes and the previous brief. A new issue is first checked against
existing changes that already handle the same problem; attaching to one needs
evidence and the user's approval.

## 5. The change lifecycle

### Start, pause, interrupt

- A change is created **not started**. Nothing runs until the user presses
  **Start**; the context package becomes the main agent's first Input.
- **Pause**: no new work is dispatched; running steps finish. **Resume**
  continues.
- **Interrupt**: cancels the main session's current turn at once (including a
  running tool call) and stops its subagents; the session waits for the user.
  Not a failed attempt.
- **Main session**: one per change, kept across app restarts. The user can open
  a **new session**; the old one writes a handoff summary first.

### Phases

| Phase | Who | Output | Ends with |
|---|---|---|---|
| **define** | main agent (scouts if needed; advisory spec reviewer) | proposal and design fields; **spec delta** as records | **Define gate** (human) |
| **plan** | main agent (advisory plan reviewer) | units: covers, scenarios, files, depends, one `Verify`, difficulty, tags; `verify-red-on-base` run by the application | **Plan gate**: `always` human by default; `on-escalation` per project setting |
| **build** | main agent or implementer subagents, by **build mode** | commits per unit; red → green receipts recorded by the application | every unit done |
| **review** | independent subagents always: whole-change reviewer, personas by tags, verifier per finding | findings routed: unit → reopened; needs decision → question; out of scope → follow-up; lowered standards → critical | self gate: latest round at `HEAD`, nothing blocking |
| **ship** | main agent | durable docs table | **Ship gate** (human), then merge |

**Build mode** per change (chosen at Start or on the plan gate, overridable per
unit): `auto` (default: subagent when 3+ units, difficulty ≥ medium or context
≥ 60%; else inline) · `inline` · `subagent`.

**Difficulty → model** mapping in project settings decides the worker's model
and thinking level.

**Loops and caps:** unit attempts 3 (or 2 identical failures), review rounds 3,
change iterations 3 → a **stuck** request. Choosing an option restarts the
budget; dismissing does not.

### Derived status

Each change has a phase and one derived status (every reason is listed):

`waiting-for-you` > `blocked` > `paused` > `running` > `waiting-external` >
`queued` > `ready`; closed: `done`, `abandoned`.

Units: `blocked` (dependency not done) · `ready` · `running` · `stuck` · `done`
· `reopened`.

### Priority, dependencies, slots

- Priority `urgent | high | normal | low`; among started changes, free worker
  slots go by priority, then start time. A running unit is never interrupted.
- `dependsOn` between changes; a dependency is satisfied when that change is
  done (merged). Project setting `dependencyBlock`: `start` (default: cannot
  Start before) or `build` (define and plan may run; build waits).
- One extra slot is reserved for waking a session because of the user.

### Merge and close

After the ship gate the application marks the PR ready and requests reviewers.
**Merge is in the app, always squash**: with CI, only when every required check
passed; without CI, with a warning. Merging needs a confirmation. Then the
application closes the change, deletes the branch and worktree, updates the
living docs, and handles linked issues (§9).

## 6. Human requests

| Request | Asked by | Screen focus |
|---|---|---|
| Shaping review | shaping agent | brief, findings, proposed changes and dependencies (editable) |
| Define gate | main agent | structured spec delta (New / Changed / Removed blocks, WHEN/THEN cards), proposal, glossary |
| Plan gate | main agent / rule | units, dependency graph, coverage matrix, red-on-base, difficulty and tags editable |
| Question | any agent | 2–4 candidates; answer later (non-blocking) |
| Stuck | main agent | attempts with output, hypothesis, 2–3 options |
| Amendment | main agent | old vs new unit |
| New dependency | main agent | the dependency graph after adding |
| Scope decision | orchestrator | the cost of each option (§7) |
| Ship gate | main agent | durable docs, review summary, diff, CI |

Shared rules: facts first, agent briefing labelled; recommended choice marked,
never preselected; only a click answers; the screen goes stale and disables its
buttons when its content changes; inline comments attach to requirements or
scenarios. **Request changes** goes straight back to the agent, which revises
and asks again.

## 7. Messages, routing and Inputs

### Routing a user message

- **Structural first.** A reply in a change's or Shaping's chat thread, or a
  message sent from its page, goes straight to that session.
- **Top-level messages**: the orchestrator decides one of
  - `reply`: questions, status, opinions, anything without a clear intent to
    change the project; nothing is created;
  - `command`: start, pause, interrupt, priority, open a screen;
  - `attach`: an **explicit reference** (chip, name, PR, issue) to one change,
    and the request fits its scope;
  - `shape`: an issue is sent, or there is a clear intent to change the project
    that no change covers.
- Similar topic without an explicit reference never attaches. Every routing
  shows where the message went and can be redirected with one action.
- A session may hand a message back as beyond its scope (one-line reason).

**References:** `@` opens a fuzzy search over every project item (changes,
Shapings, capabilities, requirements, scenarios, units, requests, findings,
documents, issues, PRs, sessions). A reference stores the version at send time.

### Scope rule: amend the change or open a new one

| Change state | defect | clarification | correction | enhancement |
|---|---|---|---|---|
| not started / before Define gate | amend | amend | amend | amend |
| Define approved, Plan not | amend | amend | amend (back to define) | new change |
| Plan approved | amend | amend | **ask** (scope decision with costs) | new change |
| closed | new change | new change | new change | new change |

A new change depends on the current one (`followUpOf` when it is closed); the
current change ships what was approved.

### Inputs while an agent runs

- Inputs are stored per session and delivered **in order, one at a time, at the
  next step** of a running turn (steer), or wake an idle session. Delivery is
  idempotent; delivered and read are recorded.
- Classes: `answer`, `instruction` (acknowledged once in the chat), `signal`
  (Verify, CI, review comment, dependency merged), `notice` (no wake).
- Inputs are hints; agents read current state before acting, and tools refuse
  stale actions.
- When the change goes back (request changes, back to define, unit reopened),
  subagents whose task no longer holds are stopped; partial commits stay.
- User Inputs go to the main session only; subagents get notes from the main
  agent.

## 8. Durable docs

Capability specs, product, glossary, constraints and decisions are **versioned
records in SQLite**. Agents never edit `specs/` files: they write a **draft
delta** through livespec tools. On every push the application renders the
living docs plus the delta into `specs/` on the branch (deterministic), so the
PR shows the spec diff. On merge the delta becomes the new version.

Concurrent edits: project setting `specConcurrency`: `lock` (default: one
started change per item) or `detect` (conflicts found at merge, revised on the
Define gate).

## 9. Forge (v1)

| Event | Forge write |
|---|---|
| Shaping approved | labels `livespec:<change>` on related issues, one comment each; a new issue for every change without a related issue |
| first unit done | push branch, open a **draft PR** with the standard description |
| each unit done | push, update the PR's unit checklist |
| review round | review comments on the PR |
| ship approved | PR ready, reviewers requested |
| merged (in app) | squash merge; linked issues closed when all their changes merged; one comment |
| abandoned | PR closed; labels removed from issues with a one-line comment |

Rules: forge writes happen only after the user's approval of the step that
causes them; one comment per approval; the application never closes an issue
for other reasons. All writes use the **user's connected account**, each
starting with a fixed marker line the application adds.

**Not in v1:** PRs whose code comes from third parties as inputs (backlog).

## 10. Settings

| Scope | Setting | Default |
|---|---|---|
| project | connection (GitHub or Gitea account from `gh` / `tea`) | — |
| project | `planGate` | `always` |
| project | `dependencyBlock` | `start` |
| project | `specConcurrency` | `lock` |
| app | agent and model pool with tiers `budget` / `standard` / `premium` and tags | — |
| project | difficulty → tier, role → tier | low → budget · medium → standard · high → premium |
| app | projects root | `$HOME/ls_projects` |
| app | worker slots, concurrent Shapings | to be set in worker-pool |

## 11. Calls made without an explicit decision (please check)

1. **Small fix (no spec change)**: kept, decided. Details still to settle (lane
   rule, review before push).
2. **Routing** (§7, structural first + four decisions) and the **scope rule** were
   proposed and then built upon, but not explicitly approved.
3. **Input classes** (§7) were proposed; only Interrupt was explicitly approved.
4. Change phases no longer include `shape`; pi-livespec's `shape` interview moves
   into the Shaping.
5. **Worktrees (decided):** one worktree per change
   (`<repo>/.worktrees/<change>`, branch `livespec/<change>`); every implemented
   unit works in its own worktree branched from the change worktree
   (`<repo>/.worktrees/<change>--<unit>`). When the unit is done the application
   merges it into the change branch, runs `Verify` there, and removes the unit
   worktree. After the change merges, the change branch and worktree are removed.
