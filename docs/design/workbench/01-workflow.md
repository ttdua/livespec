---
title: livespec workbench — workflow
summary: The complete v1 workflow, consolidated from every decision in 10-user-and-web-ui.md and 20-agents.md, for the user's review.
---

Status: **approved design reference** (2026-12-06). Each OpenSpec change cites the sections it implements.
reasoning behind each rule are in [10-user-and-web-ui.md](10-user-and-web-ui.md)
and [20-agents.md](20-agents.md); this file is the single place to read the flow.
Where the detail files hold an earlier, superseded version of a rule, this file
wins.

**Covers:** actors, principles, how work enters (Shaping), the change lifecycle,
fixes without a spec change, spec init, human requests and dialogs, messages
and Inputs, sessions and models, durable docs, the forge, settings.
**Not covered:** the data model (next step: workflow-core), final screen layouts.

## 1. Actors

| Actor | One per | Runs as | Tools | Job |
|---|---|---|---|---|
| **User** | — | web UI | — | chat, answer every request, Start changes, Merge |
| **Orchestrator** | project | pi-durable inside the app, model from the orchestrator pool | livespec tools only | the project chat: answer from records, run commands, route messages, open Shapings, write every chat message to the user. Never reads code, plans or rewrites messages |
| **Shaping agent** | Shaping | ACP session from the worker pool | read-only + livespec shaping tools | investigate, verify, discuss with the user, write the shaping brief |
| **Main agent** | change (one main session) | ACP session from the worker pool | its own tools + livespec main tools | define and plan itself; build inline or through subagents; dispatch reviewers; request gates; ship |
| **Subagent** | dispatch | ACP session from the worker pool, fresh context | role tools + livespec child tools | `scout`, `implementer`, `reviewer`, `verifier` |
| **Application** | — | the workbench (code) | — | owns state and evidence, runs `Verify`, enforces the flow, pushes, writes to the forge, exports `specs/`, chooses sessions and delivers Inputs |

## 2. The big picture

```text
idea / issue / message ──► orchestrator routes
                               │
          ┌────────────────────┼──────────────────────┐
          ▼                    ▼                      ▼
       SHAPING          message to a change     answer / command
          │ Shaping review
          ▼
   changes created (not started)            fix without spec change
          │ user presses Start                      │
          ▼                                         ▼
  define ─[Define gate]→ plan ─[Plan gate]→ build → review → ship ─[Ship gate]→ PR → CI → Merge
```

## 3. Principles

1. **Code decides what has one correct answer; agents decide what needs
   judgement.** Agents act only through tools; every tool checks its arguments
   against current state, so a wrong judgement cannot corrupt the workflow.
   - Code: state machine and derived statuses, gates opening only on the user's
     answer, `Verify` and receipts, push, PR, labels, comments, merge, closing
     issues, `specs/` export, spec locks, dependency checks, Input delivery,
     slots, restarts, worktrees, applying the scope table.
   - Agents (by role skills): routing a message, classifying a request,
     shaping, writing specs, plans and code, reviewing, verifying, proposing
     options.
2. **Nobody waits inside a call.** Requests and reports do not block; answers,
   messages, CI and finished `Verify` runs arrive later as stored **Inputs**,
   delivered at the next step.
3. **State is derived from recorded facts.** Nobody types a status.
4. **Store first, act after.** A restart loses and duplicates nothing.
5. **Structured data.** Workflow data and durable docs are typed records in
   SQLite; markdown only for prose inside a record.
6. **Least attention.** The user's attention is asked for only when an answer is needed;
   every request carries the context needed to answer it.

## 4. Shaping: how new work enters

An idea or an issue never becomes a change directly.

1. **Open.** The orchestrator opens a Shaping (or adds to an open one the
   references point to). A Shaping runs at once: no Start, no priority; a limit
   on concurrent Shapings applies.
2. **Investigate.** The shaping agent first searches the repository's issues
   (open and recently closed) for related ones and reads them as context; then
   reads code, history and the living docs (scouts for wide surveys), and
   records **findings with evidence** (confirmed, refuted, unclear).
3. **Discuss.** One concrete question at a time, in the Shaping dialog. The user
   can add sources at any time.
4. **Brief.** Sources, related issues, findings, the user's decisions in their
   words, the proposed outcome, and per proposed change: name, intent, scope,
   out of scope, affected requirements, applicable constraints and decisions,
   open questions for define, priority, `dependsOn`, work profile tags.
5. **Shaping review.** Outcomes: new changes (one idea can become several
   dependent changes) · adjust an existing change (scope rule, §8) · fix without
   spec change (§6) · no change.
6. **On approval** the changes are created **not started**, each with its
   **context package**. Related issues get the change's label and one comment;
   **a change with no related issue gets a new issue** (created once, not kept
   in sync).

Issues in Shaping: an issue already labelled `livespec:<change>` starts from its
linked changes; a new issue is first checked against existing changes. The
orchestrator attaches it to a change whose scope covers it without asking; the
routing is shown in the chat and can be redirected.

## 5. The change lifecycle

### Start, pause, interrupt, sessions

- **Start** (user) creates the change's **main session** and delivers the
  context package as its first Input.
- **Pause**: no new work is dispatched; running steps finish. **Resume**.
- **Interrupt**: cancels the main session's current turn at once and stops its
  subagents; not a failed attempt.
- The main session lives for the whole change and survives app restarts. The
  user can open a **new session** (the old one writes a handoff summary).

### Phases

| Phase | Who | Output | Ends with |
|---|---|---|---|
| **define** | main agent (scouts; advisory spec reviewer) | proposal and design fields; **spec delta** as records | **Define gate** |
| **plan** | main agent (advisory plan reviewer) | units: covers, scenarios, files, depends, one `Verify`, difficulty, tags, build mode; `verify-red-on-base` run by the application | **Plan gate**: `always` by default, `on-escalation` per project |
| **build** | main agent inline, or implementer subagents, by build mode | commits per unit in the unit's worktree; red → green receipts | every unit done |
| **review** | independent subagents always: whole-change reviewer, personas by tags, verifier per finding | findings routed: unit → reopened; needs decision → question; out of scope → follow-up; lowered standards → critical | latest round at `HEAD`, nothing blocking |
| **ship** | main agent | durable docs table | **Ship gate** → PR → CI → Merge |

**Moving between phases.** `nextPhase` validates the current phase's exit
conditions and moves exactly one phase forward in the pinned pack (no jump).
`returnToPhase` returns to any earlier phase with a reason. Which reviews run is
the pack's choice. Wherever a review ran, every finding is closed (fixed,
rejected with reason, moved to a change, new change, or needs shaping) before a
re-review and before leaving the phase; an advisory reviewer's findings must
still be closed.

**Who builds each unit** (`inline` = the main agent, `subagent` = an
implementer subagent), decided per unit when the plan is written:

1. The main agent may set it for a unit in `write_plan`; then it stands.
2. For every unit left open, the application asks the **decider** (Jev, then the
   fallback deciders) with the unit's profile, the main session's model and
   its fit for the unit, and the main session's context usage. No extra tool for
   the main agent, and a decider call is cheaper than a main-agent turn.
3. Without a decider, rules decide: subagent when the change has 3+ units,
   difficulty ≥ medium, the main session's context ≥ 60%, or the main session's
   model does not fit the unit; else inline.

The result is shown on the Plan gate as the selected value, marked with who
proposed it (the agent, the decider, the rules); the user changes any unit
before approving, and an edited build mode is proposed by the user.

### Writing and approving the plan

- `write_plan` writes the whole plan at once: units are matched by name, a unit
  left out is dropped, and one `Verify` run per unit starts on the base.
- The Plan gate can be asked once no check but `size-limits` fails. Approving
  stores the user's edits and closes the plan in one step.
- **A closed plan** stays closed for the iteration of the phase: writing it
  again is refused. A return to `plan` or `define` opens it in the new
  iteration. Leaving `plan` locks it.
- **Messages.** The main agent never has to poll for what it waits for:

| Wait | Message to the main session |
|---|---|
| base runs still going when `write_plan` or `request_gate` ended | one, after the last run, with each unit's outcome |
| change paused | at Resume: read the status; call a held `next_phase` again |
| `next_phase` held by a dependency | when the last one is merged |
| Plan gate | the answer to the request, with the edits |

### Worktrees

- One worktree per change: `<repo>/.worktrees/<change>`, branch
  `livespec/<change>`.
- Every implemented unit works in its own worktree branched from the change:
  `<repo>/.worktrees/<change>--<unit>`. When the unit is done the application
  merges it into the change branch, runs `Verify` there and removes the unit
  worktree.
- After the change merges, its branch and worktree are removed.

### Fix loop (per unit, 5 rounds)

One budget covers a failed `Verify` and review findings on the unit.
A round is one finish receipt of the unit.
Re-reviews always run in a fresh reviewer session.

| Round | Session | Model | Effort |
|---|---|---|---|
| 1 | new implementer | decider | decider |
| 2–3 | resume the implementer of round 1 | unchanged | unchanged |
| 4 | fresh implementer | the decider picks among models of a **higher tier** only; if already at the highest allowed tier, the highest allowed tier | decider; at the highest tier `xhigh` |
| 5 | resume round 4 | unchanged | `max`, set directly |
| after 5 | **Stuck** request to the user: raised after a red round 5; after a green one with a finding still open, raised by the next refused `start` | | |

Other caps: review rounds 3, change iterations (back to define after the plan
is locked) 3 → Stuck. Choosing an option restarts the budget; dismissing does
not.

### Derived status, priority, dependencies

- Change status (first match): `waiting-for-you` > `blocked` > `paused` >
  `running` > `waiting-external` > `queued` > `ready`; closed: `done`,
  `abandoned`. Units: `blocked` · `ready` · `running` · `stuck` · `done` ·
  `reopened`.
- Priority `urgent | high | normal | low` orders worker slots among started
  changes; a running unit is never interrupted.
- `dependsOn` between changes; satisfied when the other change is recorded
  merged (see Ship, PR and merge).
  Project setting `dependencyBlock`: `start` (default) or `build`.

### Ship, PR and merge

Single-user workflow: review happens in the review phase, not on the PR.

1. Ship gate approved → the application exports `specs/`, pushes and opens the
   PR (standard description, `Refs` the linked issues). Only approved work is
   pushed: new commits need a new Ship gate, which updates the open PR. A failed
   publish is repeated. Review findings are not posted to the PR; other people's
   PR reviews are not handled in v1, and a PR from a fork is never used.
2. CI runs. **Merge in the app, always squash**, by the user only and with
   confirmation. When the forge marks checks as required, only those decide;
   otherwise every check must pass. A PR that still has no check 2 minutes after
   the push can be merged after an extra acknowledgement. The merge reads the PR
   and its checks from the forge again and is refused unless the PR's head is
   both the head of the change branch and the head the user saw, and its base is
   the integration branch.
3. **One merge at a time per project**: another merge is refused until the
   merged change is recorded, because its docs check must see the new living
   docs.
   While a change is merging or landing it cannot be returned or abandoned.
4. After the merge, **the main clone is updated first**: the application fetches
   and fast-forwards the integration branch in `$HOME/ls_projects/<owner>/<repo>`
   (the equivalent of `git pull --ff-only`), so new worktrees start from the
   merged code. If that fails, the change stays open and `blocked` with a system
   problem, and the step is repeated. Open changes are not rebased
   automatically; a change whose branch is behind shows it, and its main agent
   merges the integration branch when it next works on it.
5. Then the change is recorded merged: the spec delta becomes the new version of
   the durable docs and dependent changes become `ready`. Afterwards linked
   issues whose changes are all merged or abandoned are closed with one comment,
   and the branch and worktrees are removed. Local work that was not merged is
   kept, with a warning in the log.

**A merge made on the forge** is found by polling and lands the same way.

**A merge that cannot be recorded** leaves the change open with a system
problem: the change is not in the ship phase, its branch has other commits than
the PR, the PR had another base, the integration branch does not contain the
merge commit, or an exit condition such as the docs check refuses it. Such a
change does not hold back other merges. The user can return it, abandon it, or
approve a new Ship gate: without new commits, recording the same merge is
tried again; with new commits, a new PR is opened.

## 6. Fix without a spec change

For work that changes no durable doc (bug fix restoring specified behavior,
refactor, dependency bump). No size limit; the only condition is **no change to
the durable docs**.

Flow: implement → `Verify` and review pass → PR → CI passes → the user merges.
If the work turns out to need a spec change, it becomes a change.

## 7. Spec init

Initialising or regenerating the durable docs is a **spec-init change** (a
change has no kind; see `change-lifecycle`), offered once when a project is
added and available any time as "Init specs" in the project settings.

- Template context: investigate the current codebase and write product,
  constraints, glossary, decisions and capability specs; existing specs
  (`openspec/specs/`, `specs/`, READMEs, ADRs) are evidence, not authority; the
  code decides current behavior; disagreements are drift findings.
- Flow: define = the capability map, approved by the user; docs written per
  capability with scouts gathering evidence; Define gate; documentation units
  verified by the spec validator; review; ship.
- On merge every durable doc gets a new version and `specs/` is exported.
- **Runs any number of times.** Each run is a new change named
  `spec-init-<YYYYMMDD>`, with `-2`, `-3`, ... when that name is taken.
- **At most one open `spec-init` per project**: "Init specs" opens the existing
  one while it is open.

### Change names (all changes)

- A change name is **unique within the project forever**, closed and abandoned
  changes included, because its branch `livespec/<name>`, its worktree and its
  forge label `livespec:<name>` outlive it.
- At most 41 characters (forge labels are limited to 50, `livespec:` takes 9),
  kebab-case.
- A proposed name that is taken (by the Shaping brief, the user or a template)
  gets the next free suffix `-2`, `-3`, ...; the application assigns it, never
  the agent, and shows the final name on the Shaping review.

## 8. Requests, dialogs and the scope rule

### Every interaction is a dialog

- The project's base page is the **board** (Shapings and Changes lists, grouped
  by status and by phase).
- Everything the user interacts with opens as a **dialog** with two panels: the
  **main panel** (the item and its actions) and the **related panel** (linked
  items grouped by relation). A click on any related item or reference opens
  that item's own dialog on top; each dialog is independent and keeps its state;
  a breadcrumb and `Esc` navigate the stack; a draft answer survives closing.
- **The project chat is a dialog**: conversation in the main panel; waiting for
  you, running now and items referenced in the conversation in the related
  panel.

### Requests

| Request | Asked by | Main panel |
|---|---|---|
| Shaping review | shaping agent | brief, findings, proposed changes (editable) |
| Define gate | main agent | structured spec delta (New / Changed / Removed, WHEN/THEN cards) |
| Plan gate | main agent / rule | units, dependency graph, coverage matrix, red-on-base; difficulty, tags, build mode editable |
| Question | any agent | candidates with consequences; answer later |
| Stuck | main agent | every attempt with diff and output, hypothesis, options |
| Amendment | main agent | old vs new unit |
| New dependency | main agent | graph before and after |
| Scope decision | orchestrator | options with their cost |
| Ship gate | main agent | review summary, durable docs, diff, CI |

**Required context, enforced by the application:** the ask, why now, where it
came from, at least one resolvable evidence reference, options with their
consequences, what happens if not answered. A briefing claim without evidence
is marked unsupported. The user can **discuss** a request with the agent inside
its dialog without answering it. Only a click answers; the recommended option is
marked, never preselected; the dialog goes stale when its content changes.
**Request changes** goes straight back to the agent.

### Scope rule: amend the change or open a new one

The main agent (or orchestrator) classifies a request about a change; code
applies the table.

| Change state | defect | clarification | correction | enhancement |
|---|---|---|---|---|
| not started / before Define gate | amend | amend | amend | amend |
| Define approved, Plan not | amend | amend | amend (back to define) | new change |
| Plan approved | amend | amend | **ask** (scope decision with costs) | new change |
| closed | new change | new change | new change | new change |

## 9. Messages and Inputs

- **One chat per project. Every message the user writes goes through the
  orchestrator**, including a reply under a message about a change (the
  replied-to message counts as a reference). To talk to a main agent directly,
  the user writes from the change's dialog.
- The orchestrator decides (routing skill) one of: `reply` (questions, status,
  opinions; nothing created), `command`, `attach` (an explicit reference to one
  change and the request fits its scope, or an issue or PR its scope covers;
  forwarded verbatim), `shape` (a clear intent to change the project that no
  change covers). Similar topic without an explicit reference never attaches,
  except for such an issue or PR. Every routing shows where the
  message went and can be redirected with one action.
- **The orchestrator writes every chat message to the user**; a main agent
  writes only a one-line acknowledgement under the user's message. Questions and
  gates are requests (dialogs), never chat messages.
- **References:** `@` opens a fuzzy search over every project item; a reference
  stores the version at send time.
- **Inputs** are stored per session and delivered in order, at the next step of a
  running turn, or wake an idle session; delivery is idempotent; delivered and
  read are recorded. User Inputs reach the main session only. When the change
  goes back, subagents whose task no longer holds are stopped.

## 10. Sessions and models

### Pools and deciders

- **Orchestrator pool:** models reachable through pi-ai; one is chosen per
  project when it is added.
- **Worker pool:** ACP agents (pi through pi-acp, others), the models picked
  from each, concurrency limits per agent and per model. Each model has a
  **tier** (`basic` · `broad` · `deep` · `frontier`: depth of knowledge),
  **capability scores** on 14 tags and 4 operating traits, cost, and the trait
  `effort-change-breaks-cache`. Jev assigns tier, scores and traits; the user can
  edit them.
- **Decider list (global):** Jev and any number of System One compatible
  deciders, used `ordered`, `round-robin` or `random`; a failing entry is
  skipped; **rules** are the last fallback only.
- **Empty tier:** when the needed tier has no eligible model, the nearest tier
  in the direction of `emptyTier` (`up` or `down`) is used, then the other
  direction, never `frontier`. A busy model is waited for; a waiting launch is
  tried again when models, settings or cut points change.

### Choosing

- A model is chosen **only when a session is created** (orchestrator, Shaping,
  main session, each subagent); a session never changes its model.
- The application sends the decider the work profile (tags and weights of the
  Shaping, change or unit, role, phase), the project mode and its target tier
  mix, risk signals, attempt history, models already tried, and the eligible
  candidates (enabled, free slot, allowed by the frontier switch) with tier,
  scores and cost. **The decider picks model and effort; no rule runs before or
  after it.** Only an invalid answer moves to the next decider, then rules.
- **Effort** depends on the work only; offered options are `low` … `xhigh`
  (ceiling). Inside a long session effort may change between steps, delivered
  like a queued Input, **only when the model is not flagged
  `effort-change-breaks-cache`**.
- **Mode** (per project, applies to sessions opened afterwards): a target mix of
  tiers, `budget` 50/40/10/0 · `standard` 20/53/26/≤1 · `premium` 0/50/47/≤3
  (`basic`/`broad`/`deep`/`frontier`). **Frontier switch** per project, off by
  default.
- The user's explicit model or effort on a change, unit or launch wins.

### Prompt cache

Stable prefix per role and model (role, protocol, skills, then the task);
Inputs appended, never edited into the system prompt; resume instead of
recreate; pi cache warming while idle; a freed slot prefers a session whose
cache is warm; cache reads and writes recorded per step.

### Agents cannot push

Agents get no forge token; each clone's `remote.origin.pushurl` is set to
`disabled://agents-cannot-push` so an ordinary `git push` fails with a clear
message (an **empty** `pushurl` does not work: git treats it as unset and pushes
to `url`, verified with git 2.x); the application pushes with an explicit URL
and token; forge objects on `livespec/*` that the application did not create raise a
warning.

## 11. Durable docs

Product, constraints, glossary, decisions and capability specs are **versioned
records in SQLite**. Agents write a **draft delta** through livespec tools,
never `specs/` files. On every push the application renders the living docs
plus the delta into `specs/` on the branch (deterministic), so the PR shows the
spec diff. On merge the delta becomes the new version. Project setting
`specConcurrency`: `lock` (default: one started change per item) or `detect`.

## 12. Forge (v1)

| Event | Forge write |
|---|---|
| Shaping approved | label `livespec:<change>` on related issues, one comment each; a new issue for every change without one |
| attached from the chat | label `livespec:<change>` on the named issues, no comment |
| attached message routed elsewhere | the label the application added is removed when nothing else links the issue to that change, no comment |
| ship gate approved | push, open the PR or update the open one |
| merged | squash merge (in app); remote branch `livespec/<change>` deleted; issues whose changes are all merged or abandoned closed with one comment |
| abandoned | PR closed if any, remote branch kept; labels removed from issues with a one-line comment |

Writes happen only after the user approved the step that causes them, except
the label of an attach from the chat and its removal when the message is routed
elsewhere. All writes use the user's connected account (`gh` / `tea` login), with a fixed
marker line added by the application. **Not in v1:** PRs whose code comes from
others, other people's PR reviews.

## 13. Settings

| Scope | Setting | Default |
|---|---|---|
| app | forge connections (`gh` / `tea` accounts) | — |
| app | projects root | `$HOME/ls_projects` |
| app | orchestrator pool, worker pool (agents, models, tiers, scores, concurrency) | — |
| app | decider list and strategy | rules only |
| app | total sessions, concurrent Shapings | to settle in the session pool |
| app (`config.toml`) | telemetry: DSN, environment, traces sample rate, logs on/off | no DSN (off) |
| app (`config.toml`) | log level | `info` |
| project | connection, orchestrator model | chosen when added |
| project | mode | `standard` |
| project | frontier switch | off |
| project | `emptyTier` | `up` |
| project | `planGate` | `always` |
| project | `dependencyBlock` | `start` |
| project | `specConcurrency` | `lock` |
