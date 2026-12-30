# Agents: project orchestrator, change main agent, subagents (DRAFT)

Status: **approved design reference** (2026-12-06); superseded rules are kept for their reasoning, and 01-workflow.md wins on conflict.
(`pi-livespec/docs/architecture.md` "Subagents" and "Review",
`openspec/specs/subagent-*`, `parallel-lanes`, `child-sessions`).

## How pi-livespec works (reference)

- One **parent session** (the pi session the user works in) owns the change:
  it shapes, writes the spec and the plan itself, so it always holds the core of
  the change. It keeps every piece of state, evidence, forge write and gate for
  itself (ADR 0003, parent-owned evidence).
- **Children** get role work through `subagent_dispatch <role>`: a fresh
  context, a four-layer packet (role, protocol, flow skills, task with sources),
  a structured result recorded by the parent.
- Per-phase policy in the flow pack (`subagents:` entries) suggests when to
  dispatch:
  - shape, define, plan: `scout` when the code is unfamiliar (auto); in define
    and plan an advisory `reviewer` of the spec or plan (always).
  - build: `implementer` when `units>=3`, `difficulty>=medium` or
    `context>=60%`; otherwise the parent builds the unit inline. A unit
    `reviewer` when `difficulty>=medium`. Independent ready units can run in
    parallel lanes (own worktree per unit, merged one at a time).
  - review: always independent children: the whole-change `reviewer`, personas
    by tag (security, performance, tests), and a `verifier` per finding.
- Without a subagent executor every role runs inline and leaves the same records.
- A child can ask the parent (`ask_parent`); the parent answers or turns it into
  a question for the user.

## The workbench model

| Agent | One per | Runs as | Tools | Job |
|---|---|---|---|---|
| **Project orchestrator** | project | pi-durable conversation | livespec tools only (no bash, edit, read) | the project chat, triage, starting changes when the user presses Start, priorities and worker slots, relaying the user's instructions to a change's main agent |
| **Change main agent** | change (one main session) | coding agent over ACP (pi by default) | the agent's own tools (read, edit, bash) + livespec "main" MCP tools | shape, define and plan itself; build inline or by dispatching implementers; dispatch reviewers and verifiers; request gates; ask questions |
| **Subagent** | dispatch | coding agent over ACP, fresh context | role tools + livespec "child" MCP tools | scout, implementer, reviewer, verifier |

- The main agent dispatches subagents through a livespec MCP tool; the
  application's worker pool starts the child over ACP. This replaces
  pi-subagents and works for any ACP agent.
- The application, not any agent, owns state, evidence (runs `Verify`),
  pushes, forge writes and the export of `specs/`.

### The main session

- Pressing **Start** creates the change's main session. It continues across app
  restarts (ACP `session/resume`; pi keeps its session file).
- The user can open a **new session** for the change: the old session writes a
  handoff summary, the new session starts from it plus the change's records.
  Sessions are listed in the change dialog; one is active.
- The session dialog, opened from the change dialog, shows a session's live
  progress (messages, tool calls, subagent dispatches).

### Roles and sessions

- Work is addressed to a **role**, not to a session: the main session of a
  change, the Shaping session of a Shaping, or for a subagent its task or the
  role of the session it was opened to follow (a replacement implementer of the
  same dispatch). The **holder** of a role is its session stored last, in
  whatever state. Answers, findings, scout results and unread Inputs follow the
  holder.
- **At app start** sessions are resumed first; a main or Shaping session that
  was still starting fails. The application then continues each started change
  and active Shaping: an ended holder gets one successor at once, which takes
  over the unread Inputs. For a Shaping this is past its failure cap, delay and
  budget; those limits decide about the session after that one. A main
  successor is briefed again and inherits a wait after an interrupt.
- **Agent start limit, 120 seconds:** an agent that has not answered the
  creation or resume of its session is ended and the session fails.
- **Stop limit, 10 seconds:** when an agent does not let a stop go on, its
  process is ended and the session is closed. An interrupt alone ends no agent.

### Isolation note (to settle in worker-pool)

The main agent has bash. Workers get no forge token, but the machine may still
have git credentials (credential helper, SSH keys). The worker pool must run
agents with an environment that cannot push (for example an isolated git config
and no credential helper); pushes go through the application only.

## Build mode

Each change has a **build mode**, chosen by the user when pressing Start or on
the plan gate:

- `auto` (**default**): the flow pack's rule decides per unit, as pi-livespec:
  an implementer subagent when the change has 3 or more units, the unit's
  difficulty is medium or higher, or the main session's context is 60% full or
  more; otherwise the main agent builds the unit itself.
- `inline`: the main agent builds every unit itself.
- `subagent`: every unit goes to an implementer subagent.

On the plan gate the user can also override the mode of a single unit. The mode
only decides who builds; evidence is the same either way (the application runs
`Verify` and records receipts). Review is always done by independent subagents.

## Reference: how dsh-superagent works

Sources: `dsh-superagent-prototype` docs 001 (domain), 003 (execution), 004
(prompts), 007 (architecture) and `prompts/`.

### Roles

| Role | Session | Does | Does not |
|---|---|---|---|
| Main Session (`orchestrator`) | one per deployment | route candidates (accept, attach, stop, ignore), relay worker reports and questions to people, write short human-facing messages | read code or logs, plan, add requirements, solve blockers, rewrite the request (a routing note is at most 30 words; the original trigger is always passed as is) |
| Executor Session (`worker`) | one per Ticket, own directory | read the original source, judge scope, implement, verify, open the PR, follow CI and review, acknowledge and decide follow-ups on its own threads | message people directly in chat (the orchestrator owns that) |
| Worker subagents | under a worker | helper work with the worker's permissions | outlive the Ticket's handoff |

### Non-blocking, in five places

1. **The orchestrator never waits.** Reports, follow-up notices, new candidates
   and finished background jobs arrive by themselves as messages steered into
   its turn. It ends its turn when nothing is left. A guard refuses `sleep`,
   shell timeouts over 30 s and job waits over 5 s, because a blocked step
   delays every other candidate.
2. **Workers never block on a long command.** A foreground shell command moves
   to a background job after 5 s; the worker keeps working or ends its turn, and
   the job's end wakes it with the result. Background work keeps the worker's
   slot, for at most 30 minutes after the turn.
3. **Questions to people do not stop the work.** A worker puts one concrete
   question in its report (`human_action`); the host relays it at once and the
   orchestrator copies it unchanged to the person. The worker may continue
   unambiguous authorized work meanwhile. The Ticket shows "Awaiting answer"
   from the stored question, not from the worker stopping.
4. **Inputs are queued, not pushed into a call.** Everything for a Ticket
   (person's messages, CI, notes, policy changes) is an Input, stored first and
   delivered to the worker's session inbox; the session takes it at its next
   step. The host records delivered and read, so a restart neither loses nor
   duplicates an Input.
5. **Stored work.** Every effect after a decision (relay, launch, delivery,
   reply) is stored in the same transaction and performed after commit, with
   retries and backoff.

### Messages from people

- A person's message on a thread a Ticket follows goes **straight to that
  Ticket's worker**, without Eval and without passing through the orchestrator.
  The orchestrator only gets a `follow_up` notice and may act on it only to stop
  the work when the person asks.
- The worker decides: in scope → acknowledge and do it; beyond scope or for
  another Ticket → hand it back with a one-sentence reason, and it becomes a new
  candidate for the orchestrator.
- Relays wake the orchestrator; notices (ticket ended, settings saved) are
  injected without waking it.

### Derived Ticket stage

First matching row wins: input undelivered → awaiting answer (open question) →
awaiting review (`ready`) → blocked or failed (no person's message since) →
queued (no running assignment) → idle (waiting for a trigger) → working.

### Slots

A concurrency limit on worker slots, plus one extra slot reserved for a
person's message or a status request, so new work never prevents a person from
continuing an existing Ticket. Wakes take priority over new launches.

## Proposed standard process (non-blocking, adapted from dsh-superagent)

### Principles

- **Nobody waits inside a call.** Agents send requests and reports, then keep
  working or end their turn. Answers, user messages, CI results and finished
  background work arrive later as **Inputs** that wake the agent.
- **Store first, act after.** Every message, Input, report and effect is stored
  in the same transaction as the decision that caused it, then performed with
  retries. A restart neither loses nor duplicates anything.
- **The orchestrator routes, the main agent works.** The orchestrator never
  reads code, plans or adds requirements. It forwards the user's message
  **verbatim** with its references, plus a routing note of at most 30 words.
- **Gates are enforced by the application, not by waiting.** A main agent may
  continue work that does not depend on a pending answer, but the application
  refuses any tool the current state does not allow (for example `unit_start`
  before the plan gate is approved).
- **Speak only when the user must act or can use a result.**

### Objects

| Object | What it is |
|---|---|
| Message | one user message in the project chat, with its references |
| Reference | a pointer to a project item (kind, id, version at send time) |
| Input | something delivered to a change's main session: a forwarded message, a request answer, a CI result, a PR review comment, a finished Verify run, a note |
| Report | what a main agent tells the application: `progress` (timeline only), `question` / gate request, `ready`, `blocked`, `failed` |
| Request | a human request (gate, question, stuck, ...) answered on a review screen |

### Flow

```text
User ──message+refs──► Orchestrator ──route──┬─ answer in chat (from records)
                                             ├─ forward ──► Input ──► Main agent (change)
                                             ├─ triage  ──► scout ──► Triage request
                                             └─ pause/stop (explicit user instruction only)

Main agent ──ack──────────────► chat (one line under the user's message)
           ──progress─────────► timeline only
           ──request──────────► review screen + waiting count   (keeps working)
           ──ready/blocked────► Orchestrator ──► short chat message + widget

User answers on review screen ──► Input ──► Main agent (woken)
CI / PR review / Verify result ──► Input ──► Main agent
```

1. **Message.** The user writes in the project chat and may insert references.
   The message is stored and the orchestrator is woken.
2. **Route.** The orchestrator decides with one routing tool, one item per
   message: `answer` (status questions it can answer from records), `forward`
   (to one or more changes, verbatim, with refs), `triage` (new work), `pause` or
   `stop` (only when the user asks for it explicitly).
3. **Acknowledge.** A main agent that receives a forwarded request acknowledges
   once, naming the object and the intended result; the line appears under the
   user's message in the chat.
4. **Work and ask.** The main agent works through the phases. When it needs the
   user it files a request and continues with independent work or ends its turn.
5. **Answer.** The user answers on the review screen; the answer becomes an
   Input that wakes the main agent at its next step.
6. **Report.** `progress` stays on the timeline. `ready`, `blocked`, `failed` and
   new requests reach the orchestrator, which writes a short chat message with a
   widget only when the user must act or can use the result. It never repeats an
   unchanged outcome.

### Slots and waking

- Worker slots have a limit per app; one extra slot is reserved for waking a
  session because of the user (a forwarded message or an answer), so new work
  never delays the user's own changes.
- Finish work in progress first (decided 2026-12-13, replaces "wakes before
  launches, launches by change priority then start time"): first every wake and
  subagent launch of a change or Shaping whose main session is live, then the
  re-opened main session of a change that ran before (replacement, resume), then
  the first main session of a new change or a new Shaping. Within each tier:
  priority, then the change's start, then a warm cache. A paused change starts
  no new session until it is resumed.
- Long commands (Verify, tests) run in the background; their result is an Input.

## References and search

In the chat, `@` opens a **fuzzy search over every item of the project**. The
chosen item becomes a reference chip in the message.

| Kind | Examples |
|---|---|
| change | `per-ip-cap` |
| capability, requirement, scenario | `rate-limit › Per-IP cap › rejects 101st request` |
| unit | `per-ip-cap › U3 Retry-After header` |
| request | `per-ip-cap › Define gate (2)` |
| finding | `per-ip-cap › review 2 › F4` |
| document | proposal, design, product, constraints, a decision, a glossary term |
| forge | issue `#12`, PR `#30` |
| worker session | `per-ip-cap › implementer U3 #2` |

- Typing filters by kind with a prefix (`req:`, `u:`, `chg:`, ...); results show
  kind, path, title and current state; open changes and recent items rank first.
- Issues and pull requests are kept as copies once they are referred to, and are
  listed only with the `is:` or `pr:` prefix.
- Index: SQLite FTS5 with the trigram tokenizer over titles and text, plus fuzzy
  scoring of titles for typos; updated in the same transaction as the records.
- A reference stores the item's version at send time. Agents resolve it through
  a livespec read tool, which returns the current content and says when it
  changed since the message was sent.
- References in agent messages and widgets use the same format, so anything an
  agent mentions can be opened.

## Routing by the state of what the message refers to (proposal)

The orchestrator routes a message by the **state of the change it concerns**.
A reference to a doc item (capability, requirement, scenario, decision, ...)
resolves to the started change that holds its lock or draft delta, if any;
otherwise it concerns the living docs only.

| Message concerns | Session | Route |
|---|---|---|
| a started change, session busy | running | Input, taken at the next step |
| a started change, session idle | exists, no turn | Input wakes the session (resumed if needed) |
| a change not started yet (`ready` / `blocked`) | none | Input stored on the change, shown on its page; delivered as the first Input when the user presses Start. The orchestrator confirms in one line that it is noted |
| a living doc item no open change touches | none | **triage**: a scout investigates with the references; the triage screen proposes attach to an open change, a new change, a small fix, or no change |
| a closed (merged or abandoned) change | none | **triage** with the closed change as context; a closed change never reopens, a new change records `followUpOf: <closed change>` |
| nothing specific (an idea, a problem) | none | **triage** |

Inside a started change, the main agent decides as a dsh-superagent worker
does: a request **within the change's scope** is acknowledged and done (a spec
edit after the define gate sends the change back to define, so the user reviews
it again); a request **beyond the scope** is handed back with a one-sentence
reason and becomes a triage candidate.

Triage of a reference to an item locked by a started change proposes either
attaching to that change or a new change that depends on it.

## Scope decision: amend the change or open a new one (proposal)

A request about work that already has a change (a user message, a handed-back
follow-up, a PR review comment beyond a unit) gets a **scope decision**: amend
that change, or open a new change, the way a team opens a new issue for an
enhancement instead of reopening a pull request that is about to merge.

### Classification

The orchestrator (with a scout when the references are not enough) classifies
the request against the change's **approved** requirements:

| Class | Meaning |
|---|---|
| `defect` | the change does not yet deliver what its approved spec says |
| `clarification` | the approved spec is ambiguous; the request picks a reading without adding behavior |
| `correction` | the approved spec is wrong: shipping it as approved would ship behavior the user does not want |
| `enhancement` | new or different behavior on top of what the change delivers |

### Rule

| Change state | defect | clarification | correction | enhancement |
|---|---|---|---|---|
| not started, or before the define gate is approved | amend | amend | amend | amend |
| define approved, plan not approved | amend | amend | amend (back to define) | **new change** |
| plan approved: build, review, ship | amend (reopen the unit or add a fix unit) | amend (question or amendment) | **ask** | **new change** |
| closed (merged or abandoned) | new change | new change | new change | new change |

- **New change** means: a new change, not started, with `dependsOn` the current
  change (or `followUpOf` when that one is closed). The current change continues
  unchanged and ships what was approved.
- **Ask** (correction after the plan is locked): a scope request shows the cost of
  each option, so the user decides knowingly:
  - amend: back to define; units whose requirements change are reopened (listed),
    gates to approve again (listed);
  - ship as approved, then a new change that corrects it (`dependsOn`);
  - abandon the current change and open a new one.

### Who decides

- **Without asking:** when the rule gives amend with zero rework (not started,
  or before the define gate), or the class is `defect`. The orchestrator forwards
  the request and says in one chat line what it did.
- **Triage screen:** whenever the rule gives a new change; the user approves
  the new change (name, priority, dependencies) as for any triage.
- **Scope request:** for `correction` after the plan is locked.
- The classification and its reason are recorded on the change timeline. The user
  can always override: "amend instead" or "new change instead" from the chat.

## Input while an agent is running

### How dsh-superagent does it (from `src/executor/dsh.ts`, `src/app/delivery.ts`)

- Everything for a Ticket is a stored **Input**; `undelivered` is a per-Ticket
  queue. A `delivery` effect delivers them **one at a time, in order**, after
  re-reading the Ticket before each one (stop if it ended or another Assignment
  took over).
- Each Input is sent with **steer**: it lands in the session inbox and is taken
  at the **next step** of the running turn, never by interrupting a tool call.
  An idle session is woken (a slot is reserved; a person's message gets the
  reserved extra slot).
- Delivery is **idempotent** by Input id: the host checks history and the
  pending inbox before sending, so retries and restarts do not duplicate.
- The host records **delivered** and **read** (`agent/inbox/claimed` + a later
  report or turn end). Unread Inputs are re-delivered to a new Assignment.
- Long input text is cut and replaced by a resource pointer the worker reads.
- The worker, not the host, decides what the Input means (in scope, hand back,
  stop).
- Only a person's **stop** cancels a turn; nothing else interrupts work.

### Proposal for livespec workbench

Same mechanism (stored Inputs, ordered per change, steer at the next step,
idempotent, delivered/read tracking), plus three livespec-specific rules.

**1. Input classes.** Each Input has a class that decides how it is delivered:

| Class | Examples | Delivery |
|---|---|---|
| `answer` | gate result, question answer, stuck choice, scope decision | steer at the next step; the domain state already changed (phase moved, unit unblocked) when it arrives |
| `instruction` | a user message routed to the change | steer at the next step; the agent acknowledges once |
| `signal` | Verify finished, CI result, PR review comment, dependency merged | steer if the session is running; wakes it if idle |
| `notice` | another change locked a spec item, settings changed | appended to the next turn without waking the session |

**2. State is truth, messages are hints.** An Input tells the agent *that*
something changed; the agent reads current state through livespec tools before
acting. Every livespec tool call is checked against the current state, so an
agent that has not read an Input yet still cannot act on stale state (for
example, `unit_finish` after the user requested changes on the plan is refused
with the reason). This replaces pi-livespec's polling and phase card.

**3. Work in flight when the change goes back.** When an answer or instruction
moves the change backwards (request changes, back to define, unit reopened):

- the main session gets the Input at its next step and re-plans;
- **subagents whose task no longer holds are stopped** by the application (for
  example implementers of units the new spec reopens); their partial commits are
  kept on the branch and reported in the Input;
- subagents whose task still holds keep running;
- a stop never counts as a failed attempt.

**Main session vs subagents.** User Inputs go to the change's **main session**
only. Subagents never receive user messages; the main agent decides whether to
pass something on (through the livespec tool that sends a note to its child).
This keeps one owner of the change's context.

**Visible in the UI.** Each Input appears on the change timeline with its state:
queued, delivered, read, acknowledged (for instructions). The chat shows the
acknowledgement line under the user's message.

### Interrupt

The change dialog has an **Interrupt** action, separate from Pause:

| Action | Effect |
|---|---|
| Pause | no new work is dispatched; running turns and subagents finish their current step; Resume continues |
| Interrupt | cancels the main session's current turn at once, including a running tool call (as Esc in pi); when a turn was cancelled, the change's running subagents are then stopped in the background, after the interrupt has answered; the session then waits for a new `instruction` or `answer`; a `signal` or `notice` does not restart it. Inputs not yet read stay queued. Not a failed attempt |

Interrupt is a user action only; no agent or rule triggers it.

## Agent runtime contract (decided)

livespec runs any ACP coding agent (pi via pi-acp, opencode, claude-agent-acp,
codex-acp, later others) under one set of business rules. This section is the
contract between livespec and the adapters.

### Principles

- **P1.** Business logic lives only in livespec (inputs, session-pool, decider).
  Adapters hold no workbench rules.
- **P2.** One neutral `AgentSessionPort`: `deliver` returns `started` or
  `steered`; the port emits `turn-started` and `turn-ended`. No agent-specific
  notion crosses it.
- **P3.** One generic ACP client driven by the `initialize` capabilities, plus a
  small declarative `AgentProfile` for what ACP does not say.
- **P4.** Correctness relies only on shared meaning. A behaviour only one
  runtime has may be an optional optimisation, never something correctness
  depends on.
- **P5.** Every capability has a fallback that is safer, never less safe.
- **P6.** A behaviour added to an adapter that livespec ships or relies on is
  checked against at least two reference adapters and the ACP standard or
  proposal, for meaning, not only wire shape.

### Contract

| Capability | Shared meaning | Fallback |
|---|---|---|
| Steer while running | `_session/steering` → `injected`: the agent owns the steer. It is read in this run or the next, and the adapter never drops it | hold the Input to the turn boundary and send it with `session/prompt` |
| Steer while idle | `promptRequired`, returned when the request opts in with `_meta.steering.idleBehavior: "promptRequired"`; the host then wakes the session with `session/prompt` | The host always sends the opt-in. If an agent still answers `startedNewTurn`, the Input counts as delivered and that turn as started; the host never sends a second `session/prompt`. An agent without steering is woken with `session/prompt` directly. |
| Read | ACP v1: the Input is read when the turn completes after delivery. ACP v2: a user message with the matching `messageId` | the v1 rule |
| Effort mid-turn | `session/set_config_option` on the `thought_level` option; applies from the next step, never interrupts | keep the current effort |
| Resume | `session/resume` or `session/load`, per capability | new session with context reloaded |
| Tool limits | wire allowlist per profile | permission policy; an agent with neither is refused for read-only roles |
| Usage | `usage` / `usage_update`, mapped by profile | recorded as unknown |

### Agent matrix (verified 2026-12-13 against adapter sources)

| Agent | Steering | Notes | Handling |
|---|---|---|---|
| pi-acp | yes (v1) | keeps the `injected` meaning: a late steer stays in pi's queue for the next run; wire checked by a recorded exchange in CI (#162) | native |
| opencode v2.5.1 | yes | a late steer stays in its inbox; `resume: false` | native |
| claude-agent-acp v0.117.1 | yes | holds the turn until the steered work ran (`Turn.steeredEchoes`); the default idle answer is `startedNewTurn`, so livespec sends the opt-in | native |
| codex-acp | yes (v1, lossy) | drops a steer silently if the turn completes before Codex records it (`trackSteerLanding`), which breaks `injected` | `hold` on v1 (the `default` profile until #176); steer via ACP v2 (#159) |
| pig-acp, Gemini CLI, agy | none or unverified | | `hold` (the `default` profile holds) |

A profile expresses a deviation as one semantic flag
(`steering: "ext" | "hold"`), never as agent-specific code.

### Verification

- The `AgentSessionPort` contract suite gains the semantic cases:
  - a late `injected` steer is read in the next run, not lost or duplicated;
  - a prompt during a turn errors or queues without breaking the turn;
  - on `promptRequired` the agent receives nothing and the host wakes the session with `session/prompt`;
  - the read rule holds for v1 and v2;
  - mid-turn effort does not interrupt.
- The suite runs against a fake ACP agent (v1 and v2) and recorded fixtures per
  adapter in CI, plus opt-in smoke tests against the real adapters (#158).
- An agent is enabled in the pool only after it passes the suite with its
  profile.

### Roadmap

1. #162 `session-pool-steering-wire` (done). The session pool decodes
   `injected` / `promptRequired` / `startedNewTurn` and sends the
   `idleBehavior` opt-in on every steering request.
   - The pi profile is `ext`.
   - The `default` profile is `hold`, so unverified agents (codex-acp v1
     included) hold Inputs to the turn boundary.
   - #42 is closed; #162 was its follow-up.
2. #158 agent-profiles.
3. #159 acp-v2: exact read via `messageId`; codex and claude steering via v2.
4. Follow ACP PR #1261; when merged, switch to the standard method and keep the
   `_session/steering` alias for a while.

## Shaping: from issues, PRs and ideas to changes (proposal; supersedes "triage")

In pi-livespec, `shape` is the first phase of a change (`interview-me`, optional
`idea-refine`, scout when the code is unfamiliar, self gate), and a shape that is
too big becomes an initiative (`initiative_propose` → `initiative` gate → several
change issues in `shape`). The workbench moves shaping **before** any change
exists, so an issue or a PR is never turned into a change directly.

### Concept

A **Shaping** is a discussion that turns inputs into zero or more approved
changes. It has its own agent session and its own conversation with the user.

| | Shaping | Change |
|---|---|---|
| Input | issues, PRs, chat messages, references to docs and changes | an approved shaping brief |
| Agent | **shaping agent**: one coding-agent session over ACP, read-only (read, search, `gh`/forge reads through livespec tools), may dispatch scouts | change main agent |
| Talks to the user | yes, in the shaping's own thread | through requests and the project chat |
| Output | a **shaping brief** with a set of proposed changes | code, spec delta, PR |
| Ends | approved (changes created), declined, or merged into another shaping | merged or abandoned |

The change phases become **define → plan → build → review → ship**; `shape` is
no longer a change phase.

### Flow

```text
User sends issue / PR / idea (+ refs) in the project chat
        │ orchestrator: route by content; create a Shaping (or add to an open one)
        ▼
Shaping session  ── investigate ── verify ── discuss with the user ──┐
  (read-only; scouts for unfamiliar code; reads issue/PR threads)    │
        │                                                            │
        ▼                                                            │
Shaping brief  ── Shaping review screen ── request changes ──────────┘
        │ approve
        ▼
Changes created (not started), each with its full context;
each issue source gets one comment + labels
```

1. **Open.** The user sends issues, PRs or an idea to the orchestrator. The
   orchestrator reads them and routes by content (see *Revised routing
   proposal*): when the outcome is new work, it opens a Shaping (or adds the
   inputs to an open one) and links its thread in the chat. It never
   investigates, verifies or settles what to change.
2. **Investigate and verify.** The shaping agent reads the inputs and their
   threads, reproduces or checks the claims where it can (read-only: reading
   code, history, existing specs; scouts for wider surveys), and records
   **findings with evidence**: what is confirmed, what is not, what is unclear.
3. **Discuss.** The shaping agent talks with the user in the Shaping thread, one
   concrete question at a time (`interview-me`, `idea-refine`). The user can add
   inputs and references at any time; they are Inputs to the shaping session.
4. **Brief.** When the user and the agent agree, the agent writes the
   **shaping brief** (structured, below) and requests the **Shaping review**.
5. **Approve.** On approval the application creates the changes, not started,
   with their dependencies, and writes to the forge: one comment on each source
   issue, and the `livespec:<change>` labels. A PR source gets neither.

### Shaping brief (structured record)

- **Sources:** the issues, PRs, messages and references, with their versions.
- **Findings:** each claim checked, with status (confirmed, refuted, unclear) and
  evidence (file and line, command and output, link).
- **Decisions from the discussion:** what the user decided, in their words.
- **Proposed outcome:** one or more new changes · amend an existing change (by
  the scope rule) · small fix · no change (with reason).
- **Per proposed change:** name, intent, scope, out of scope, affected
  capabilities and requirements (references), constraints and decisions that
  apply, open questions left for define, priority, `dependsOn`, the source items
  it covers.

### What a created change carries

Every change created from a Shaping starts with its **context package**, which
the main agent receives as its first Input when the user presses Start: the
brief's part for this change, the findings and decisions, the source items, and
references to the affected docs. Define starts from it; the change keeps a link
to its Shaping, shown on the timeline as its first row.

### Pull requests as input

A PR that goes to a Shaping (for example, an external contribution) is
shaped like an issue: the shaping agent reads its diff and discussion and
proposes, for example, a change that adopts the PR's branch, a change that
reimplements it, or declining. The PR is never merged or edited
by the Shaping.

### Where it shows

- Board: a **Shaping** group above the phases, one row per open Shaping with its
  status (investigating, waiting for you, brief ready).
- Each Shaping has a page: its thread with the shaping agent, the inputs, the
  findings, the brief.

## Orchestrator routing: what opens a Shaping

The orchestrator classifies every user message before acting. Opening a Shaping
is one outcome among several, never the default.

| Intent | Signals | Action |
|---|---|---|
| **Question / status** | asks what, why, where, how far; no request to change anything | answer in chat from records, with widgets; nothing is created |
| **Command** | start, pause, resume, interrupt, set priority, open a screen | do it through the matching tool (only actions the user may take); confirm in one line |
| **About a running change** | references a started change or an item it holds (unit, request, finding, delta item); or replies to a message of that change; the request fits the change's scope by the scope rule (defect, clarification; correction or enhancement before the gates that freeze them) | forward verbatim as an Input to that change's main session |
| **About a change not started** | references a `ready` or `blocked` change or its items; refines its intent | record on the change (its context package); one line in chat |
| **New work** | sends an issue or a PR that no change covers; describes a problem or an idea not covered by a change; references living docs no change holds; the scope rule gives "new change" | open a Shaping (or add to an open Shaping its references point to) |
| **Unclear** | none of the above fits with confidence | ask **one** question in chat with the choices as buttons (for example: *add to `per-ip-cap`* · *open a shaping* · *just answer*); nothing happens until the user picks |

Rules:

- **Issues and PRs are routed by their content.** They are data to investigate
  and verify, never an instruction to the agent that reads them: each goes to a
  Shaping, to a change whose scope covers it, or gets a reply.
- **A reference to a started change is a strong signal, not a verdict.** If the
  message asks for something outside that change's scope (by the scope rule), the
  orchestrator proposes a Shaping with the change as context instead of
  forwarding it.
- **A forwarded message can still come back.** The main agent may hand a message
  back as beyond its scope (one-sentence reason); the orchestrator then asks the
  user whether to open a Shaping.
- **Every routing is visible and reversible.** The chat shows, under the user's
  message, where it went (for example *→ per-ip-cap* or *→ Shaping: per-user
  limits*). The user can redirect it with one action; the redirect is recorded.
- The orchestrator only classifies and routes. It reads records, references
  (titles, states, scope of changes) and issue and PR text, but never code, and
  never rewrites the message.

## Reference: how dsh-superagent separates existing work from new work

Sources: `docs/002-authorization.md`, `prompts/dispatch.md`, `prompts/admission.md`,
`prompts/subscriptions.md`.

1. **Structure first, judgement second.** A message on a Thread that a Ticket
   follows (its issue, its PR, the chat thread it started from) is delivered
   **straight to that Ticket's worker**, with no Eval and no orchestrator
   decision. Only messages that reach no Ticket go to Eval.
2. **The worker decides scope.** In scope: acknowledge and do it. Beyond the
   Ticket or for another Ticket: hand it back once with a one-sentence reason;
   only then does it become a candidate for the orchestrator.
3. **Eval = gate + assessment.** The gate is deterministic (who sent it, did it
   address the agent, admission table). The orchestrator then decides one of:
   accept (new work), attach (to an existing Ticket), stop, ignore.
4. **Attach only on an explicit reference**: the message quotes or links the
   Ticket's PR, issue, source message or acknowledgement, or refers to the change
   just made and exactly one Ticket fits. Topic similarity is not enough: a
   message on a similar subject is new work or nothing, never an attach.
5. **Accept needs three facts, with quoted evidence** (`intent_evidence`): the
   discussion targets this project; someone expresses intent to have a specific
   change made; the direction is settled. A preference, a hypothetical, or a
   design debate is not a request: "do not convert design debate into a ticket".
6. **When unsure, do nothing quietly.** "When intent remains uncertain, ignore
   quietly and let subsequent messages establish it; do not ask humans to confirm
   routine chatter." Ignore always records a reason.
7. **One source message produces at most one Ticket**; accept is idempotent by
   message id; the orchestrator checks existing Tickets (open and ended) to avoid
   duplicates.

## Revised routing proposal (replaces the "Orchestrator routing" table above)

Adapted to a one-to-one chat (every message addresses the agent, so "ignore"
becomes "reply without acting") and to livespec (new work goes to a Shaping,
not straight to a change).

**1. Structural routing (no classification).**

- The project chat has **threads**: every message an agent posts about a change
  or a Shaping (acknowledgement, result, question, widget) starts or continues
  that object's thread. A reply in that thread, or a message sent from the
  change page or Shaping page, goes **straight to that session** as an Input.
- The main agent (or shaping agent) decides scope by the scope rule; beyond scope
  it hands the message back with a reason, and the orchestrator then treats it
  as a top-level message.

**2. Top-level messages: the orchestrator decides one of four.**

| Decision | When | Effect |
|---|---|---|
| `reply` | a question, status request, opinion, preference, hypothetical, or anything without a clear intent to change the project | answer in chat from records; nothing is created; the chat shows small actions *open a shaping* and *send to <change>* under the reply |
| `command` | an explicit action the user may take (start, pause, interrupt, priority, open a screen) | done through the tool; one line |
| `attach` | an **explicit reference** to one started or not-started change or to an item it holds (chip, name, its PR or issue), and the request fits its scope by the scope rule; or an issue or PR that the change's scope covers by that rule | Input to that change (or its context package if not started) |
| `shape` | intent to change the project is clear (what to change is named, even if how is open) and no change covers it, or the scope rule gives "new change" | open a Shaping, or add to an open Shaping the references point to |

- Opening a Shaping needs intent to change the project, **not** a settled
  direction: settling the direction is the Shaping's job (where dsh-superagent
  ignores an unsettled design debate, the workbench lets the user choose to
  shape it).
- Every decision records its reason and the quoted evidence; the chat shows
  where the message went, and one action redirects it.
- Similar topic without an explicit reference never attaches. The one
  exception is an issue or PR that a change's scope covers by the scope rule
  (see *Issues in shaping*).
- One message opens at most one Shaping; the orchestrator checks open Shapings
  and changes first to avoid duplicates.

## Issues in shaping (decided)

The orchestrator routes an issue by its content: to an open Shaping or an open
change that holds it, or handles the same problem and whose scope covers it, to
a new Shaping, or to a reply. A PR is routed the same way, but is stored as a reference source and gets
no label. What a Shaping does depends on whether the issue was shaped before:

| Issue state | Shaping starts from | Typical outcomes |
|---|---|---|
| **Already linked** (has `livespec:<change>` labels) | the linked changes, their state and the previous shaping brief, if any; the user's new message and the issue's comments since then | adjust a linked change (by the scope rule: amend, or a new change that depends on it); no change needed (reply on the issue) |
| **New** | a search of every open change, and of changes closed recently, for one that already handles the same problem (capabilities, requirements, intent, linked issues) | **attach** to that change: add its label to the issue, one comment, and adjust the change to cover the issue (by the scope rule); or new changes; or no change |

- Adjusting a change follows the scope rule: before the define gate it is a
  plain amend; after it, a correction asks the user with its cost, and an
  enhancement becomes a new change that depends on it.
- An issue attached to a change from the chat gets the change's label at once,
  without a comment. In a Shaping, labels and the issue comment are written only
  after the user approves the shaping brief.
- An issue whose linked changes are all closed is shaped as new work, with those
  changes as context (`followUpOf`).

### Rules (compact)

1. A label may be written when an issue is attached to a change; comments are
   written only after the user approved the step that causes them.
2. One comment per approved shaping; otherwise only when a change is merged or
   abandoned.
3. After a merge the application closes an issue, with one comment, when every
   other change linked to it is merged or abandoned; an issue with another open
   change stays open without a comment. An abandon never closes an issue, and
   the application never closes one for other reasons (invalid, duplicate); the
   user closes it on the forge.
4. An abandoned change removes its label from its issues with a one-line comment.

## v1 scope for the forge (decided)

**In v1:**

- **Issues as inputs**, as planned above: the user picks open issues in the
  chat dialog and sends them to the orchestrator; each is routed by its content
  (in a Shaping, an already linked issue starts from its linked changes);
  the compact issue rules apply.
- **The change's own PR and issues**: PR description, push, review comments on
  it, CI, merge, labels and comments on linked issues.

**Backlog (after v1):** PRs whose code comes from someone else (external
contributions, bot PRs, PRs made outside the app) as inputs: reviewing,
adopting or reimplementing them. The PR notes above are kept for that work.

## Forge identity (decided)

All forge writes (comments, labels, reviews, PRs) use the **user's connected
account**. Every comment, review and PR description the application writes
starts with a fixed marker line added by the application, which agents cannot
remove or alter (for example `🤖 Written by the livespec agent on behalf of
@<user>.`). A separate agent account or GitHub App is in the backlog, for team
use and for reviewing other people's PRs.

## Shaping list and page (decided)

- **Navigation:** Shapings and Changes are separate lists in the project
  (`Shapings | Changes | Chat | Specs`), with the same row layout.
- **Shaping list**, grouped by derived status: `waiting-for-you` (a question or
  the brief waits for the user) · `investigating` · `discussing` · `approved`
  (changes created, folded) · `declined` (no change, folded). Row: name, sources
  (issues, PRs, chat), one status line, time since the last change.
- **Shaping page**, same timeline pattern as the change page: sources; timeline
  of steps (investigate, discuss, brief, review, each request-changes round as a
  new row), every row expands to its brief and report; the thread with the
  shaping agent; findings with evidence; outcome (links to the changes created
  or adjusted); a bar with what waits for the user.
- **Links both ways:** a change's first timeline row links to its Shaping; the
  Shaping lists its changes; issues link to both.
- Chat widget, the "waiting for you" list and the waiting count cover
  Shapings as they cover changes.
- **No Start and no priority:** a Shaping runs as soon as it is opened (it is
  read-only and mostly a conversation). A per-app limit on concurrent shaping
  sessions applies; extra Shapings wait as `queued`.

## Agents and models (proposal, replaces the earlier tier table)

Modelled on pi-jev-pilot, which the user already uses
(`~/.pi/agent/git/github.com/ttdua/pi-jev-pilot`, `docs/configuration.md`,
`docs/jev-contract.md`):

- **Tiers name knowledge, not effort:** `basic`, `broad`, `deep`, `frontier`,
  each mapped to one model. Effort (thinking level) is chosen separately; risky
  work raises effort, never the tier. `frontier` is capped.
- **Modes shift the mix:** `budget`, `standard` (default), `premium`.
- **Slots:** a named model with a `when` description (for example a `reviewer`
  model), chosen when the task fits the description.
- **Per launch, Jev decides** tier and effort from the task; fallback moves to a
  tier that can run, never to `frontier`.

In the workbench the application launches every agent session itself over ACP,
so pi-jev-pilot's worker routing (which hooks pi-subagents) does not apply. The
same model moves into the application:

| Setting | Scope | Content |
|---|---|---|
| Agent pool | app | ACP agents; for each, the models it offers (read over ACP) and the user's mapping `basic / broad / deep / frontier` → model, plus named slots with `when` |
| Mode | app default, overridable per project and per change | `budget` / `standard` / `premium` |
| Routing | per session launch | tier and effort decided per launch (open question: Jev, rules, or both); the model and effort used are recorded on the step |

The orchestrator runs on pi-durable with pi-ai, not over ACP, so its pool
entries come from pi-ai's providers; the same tiers apply.


## Code or agent: who decides what (decided principle)

**Code** does what always has one correct answer and must be exactly right.
**Agents** do what needs judgement, following the skills of their role, and act
only through tools. Every tool validates its arguments against current state,
so an agent's judgement can be wrong but never unsafe.

| Code (deterministic, in the application) | Agent (judgement, guided by skills) |
|---|---|
| state machine, derived statuses, gates opening only on the user's answer | routing a user message (orchestrator, through its routing tool) |
| checking every tool call against state; refusing invalid targets | classifying a request (defect, clarification, correction, enhancement) |
| running `Verify`, recording receipts, red/green | shaping: investigating, verifying claims, writing the brief |
| push, PR create/update, labels, comments, merge, closing issues | writing specs, plans, code; reviewing; verifying findings |
| exporting `specs/`, locks on spec items, dependency checks | proposing options and recommendations in requests |
| delivering Inputs, slots, restarts, worktrees | deciding what to do next within the phase |
| applying the scope rule's table once the class is given | choosing tier and effort (open question) |

Example: the orchestrator decides *that* a message goes to `per-ip-cap` (agent,
routing skill); the routing tool checks that the change exists and is not
closed, stores the Input and delivers it (code).

## Model selection (proposal; supersedes every earlier model draft above)

### Principles

- **The application gives context; Jev decides** the model and the effort for
  each session launch. Rules decide only when Jev is unavailable.
- **Tier** is a property of the model (weights, knowledge, training data).
  **Effort** is a property of the work (how carefully: longer thinking, more
  tool calls, more checking). **Capability tags** say what a model is good at.
- **Effort is not configured on models.** It follows from the change and the
  unit (difficulty, risk, priority, attempt), decided per launch.
- **Tags come from the workflow**: each step of the workflow states which
  capabilities it needs; models are scored on the same tags.

### Capability tags, derived from the workflow

| Tag | What it means | Needed by |
|---|---|---|
| `code-investigation` | read an unfamiliar codebase, trace behavior, find where things live | Shaping, scout, define, debugging |
| `requirements` | interview, turn intent into precise requirements and WHEN/THEN scenarios, spot gaps | Shaping, define |
| `api-design` | design interfaces, data models and contracts | define (design), plan |
| `planning` | split work into small, independent, verifiable units with one Verify each | plan, amendments |
| `test-design` | write tests that fail first and prove the behavior | plan (Verify), build |
| `implementation-backend` | server, domain, data access, APIs | build |
| `implementation-frontend` | UI components, state, styling, accessibility | build |
| `data-migration` | schemas, migrations, data transformations | build |
| `infrastructure` | build, CI, packaging, shell and system integration | build |
| `debugging` | find the cause of a failing test or stuck unit | build after a failed attempt, stuck reports |
| `refactoring` | change structure without changing behavior | build (refactor units) |
| `code-review` | find defects, scope violations and lowered standards in a diff | review (whole change, unit review) |
| `security-review` | find vulnerabilities and unsafe patterns | review (security persona) |
| `verification` | check a claim against evidence and refute it when wrong | verifier, Shaping findings |
| `technical-writing` | proposals, durable docs, PR descriptions, briefings | define, ship, every request briefing |
| `ui-design` | visual and interaction design judgement | define and review of UI changes |
| `routing` | classify a message and route it, without doing the work | orchestrator |

Operating traits, also scored per model: `long-context`,
`tool-use-reliability`, `instruction-following`, `speed`, `cost`.

Every launch derives its needed tags in code from the workflow position
(role, phase, step) plus the unit's tags and files (for example a unit tagged
`ui` adds `implementation-frontend` and, in review, `ui-design`).

### Model scoring

- The user adds models to the pool (picked from each ACP agent's model list).
- **Jev scores each model on every tag** (0 to 1), given full context: the model
  id and provider, its published description, context size, the user's notes,
  and, once available, observed results from the workbench (first-attempt green
  rate, findings caught, stuck count, per tag).
- The user sees the scores in Settings and can override any of them.
- Scores are recomputed when a model is added, on request, and periodically as
  observed results accumulate.

### Per launch: context to Jev, decision from Jev

Context sent (no secrets; source code only as excerpts already in the task
brief):

| Group | Fields |
|---|---|
| Work | role, phase, step, task brief, needed tags |
| Change | priority, mode (`budget` / `standard` / `premium`), size, risk tags |
| Unit | difficulty, tags, files, Verify, attempt number, earlier failures (signatures), models already tried |
| Candidates | the pool models that are enabled and have a free slot, with tier, tag scores, cost |

Jev answers: **model** (one of the candidates) and **effort** (`low` … `max`).
Code then checks the answer (candidate valid, slot free) and records model,
effort and Jev's confidence on the step.

Hard rules applied in code: when the app setting `reviewerIndependence` is on
(off by default), the rules fallback keeps a reviewer or verifier off the
implementer's model when another candidate exists. When a decider answers, its
valid answer stands; the setting reaches it only as context. A fallback never
goes to `frontier`; user overrides (model or effort on a change, unit or launch)
win.

**Without Jev** (no key, timeout, error): rules pick the candidate with the best
score on the needed tags at the lowest sufficient tier, and effort from unit
difficulty and attempt number.

### Concurrency (configurable)

| Limit | Scope | Example |
|---|---|---|
| sessions per **agent** | each ACP agent in the pool | pi: 6, claude-code: 2 |
| sessions per **model** | optional, for provider rate limits | `openai/sol-6.2`: 3 |
| shaping sessions | app | 2 |
| total sessions | app | 8 (one extra reserved for waking a session for the user) |

A candidate is offered to Jev only when every limit that applies to it has a
free slot.


### Correction: models are chosen per session, not per phase (decided)

A model is chosen **only when a session is created**; a session never changes
its model. The decision points are therefore sessions, not phases:

| Session | Created | Lives | Model chosen from |
|---|---|---|---|
| Orchestrator | project added | whole project | fixed in settings (pi-durable, `routing`) |
| Shaping session | Shaping opened | whole Shaping | Shaping profile (below) |
| **Change main session** | user presses Start (or opens a new session) | whole change: define, plan, inline build, ship | **change profile**: every need of the change at once |
| Scout | dispatch | one task | `code-investigation` |
| Implementer | dispatch per unit (and per retry) | one unit attempt | the unit's needs |
| Reviewer | dispatch per round and persona | one review | `code-review` (+ `security-review`, `ui-design` by persona) |
| Verifier | dispatch per finding | one finding | `verification` |

Consequences:

- **Change profile** for the main session: `requirements`, `planning`,
  `technical-writing`, `code-investigation`, plus the implementation tags the
  shaping brief already shows (affected capabilities, files, UI or data work),
  the change's priority, mode and size. One choice at Start.
- **Shaping profile**: `code-investigation`, `requirements`, `verification`,
  `technical-writing`.
- **Per-unit choices happen only for subagents.** This is where tags such as
  `implementation-frontend`, `data-migration`, `debugging` (on retries) matter.
- **Build mode `auto` takes the main session's model into account:** a unit is
  built inline only when the main session's model fits the unit's needs (score
  and tier); otherwise it goes to an implementer subagent with a better-fitting
  model. Retries always go to a subagent with a fresh session.
- **Effort can still change inside a session**, per turn, when the agent exposes
  a thinking-level option (pi does, through ACP `thought_level`): for example
  higher effort for plan than for writing the PR description. To confirm.

### Effort changes inside a session (decided)

Effort of a main session (change) and a Shaping session is re-decided by the
decider list on these triggers: milestones (phase transition, gate decision,
answer to a stuck report or scope decision) and, batched, a user chat message,
an orchestrator instruction, a CI failure and a review comment. CI success,
dependency merged and notice never trigger. Only models not flagged
`effort-change-breaks-cache` are changed. Triggers of one step are decided in one
request at the step boundary; the request carries each trigger's kind, id and
text (max 2000 characters each, latest 20). A milestone is held until no turn
runs and absorbs pending triggers; other triggers are delivered at once and
their effort applies from the next step. Lowering is allowed under `lowerMargin`.
No effort override is parsed from chat. Fix-loop round 5 is `max`. The change
is recorded on the timeline with every trigger kind and id it covered.

### Decider list (decided, global)

Model and effort decisions come from a **global decider list** in app settings:

- Entries: Jev (System One) and any number of System One compatible deciders,
  each with URL, model, API key variable and timeout.
- **Selection strategy** for the list: `ordered` (always the first, the next on
  failure), `round-robin` (rotate the starting entry per request), or `random`
  (random starting entry per request).
- Whatever the strategy, an entry that times out, errors or returns an invalid
  answer is skipped and the next one is asked; **rules** are always the last
  fallback, built in, cannot be removed.
- Every decision records which entry answered.

### Two pools (decided; replaces agent roles)

| Pool | Holds | Used for | Chosen |
|---|---|---|---|
| **Orchestrator pool** | models reachable through pi-ai (provider/id), with notes | the project orchestrator, which runs on **pi-durable** inside the app | per project, when the project is added (changeable later) |
| **Worker pool** | ACP agents (pi through pi-acp, others), the models picked from each, concurrency per agent and per model, Jev tag scores | Shaping, change main sessions, subagents | per session launch, by the decider list |

Adding a project asks for the repository and the orchestrator model from the
orchestrator pool. No agent roles are needed: the two pools are separate.

### Capability tags, revised for per-session choice (proposal; supersedes the 17-tag list)

Models are chosen when a session is created, and the orchestrator has its own
pool, so the tags follow the **worker session kinds** and the **unit needs**.
`routing` is dropped (orchestrator pool), `api-design` merges into
`specification`, `refactoring` into the implementation tags, `technical-writing`
becomes `writing`.

| Tag | Meaning | Used to choose |
|---|---|---|
| `investigation` | read unfamiliar code, trace behavior, find where things live | Shaping, main, scout |
| `specification` | requirements, WHEN/THEN scenarios, interfaces and data models | Shaping, main |
| `planning` | small independent units, each with one Verify | main |
| `writing` | proposals, durable docs, PR descriptions, briefings | Shaping, main |
| `verification` | check a claim against evidence, refute when wrong | Shaping, verifier |
| `backend` | server, domain, APIs | implementer; main when it builds inline |
| `frontend` | UI components, state, styling, accessibility | implementer; main when it builds inline |
| `data` | schemas, migrations, data transformation | implementer |
| `infrastructure` | build, CI, packaging, shell and system integration | implementer |
| `testing` | tests that fail first and prove the behavior | implementer |
| `debugging` | find the cause of a failure | implementer on a retry |
| `code-review` | defects, scope violations, lowered standards in a diff | reviewer |
| `security-review` | vulnerabilities and unsafe patterns | reviewer (security persona) |
| `ui-design` | visual and interaction judgement | main of a UI change; reviewer (UI persona) |

Operating traits, scored too: `long-context`, `tool-reliability`,
`instruction-following`, `speed`. Cost is a property of the model, not a score.

| Session | Needed tags |
|---|---|
| Shaping | `investigation`, `specification`, `verification`, `writing` + `long-context` |
| Change main | `specification`, `planning`, `writing`, `investigation` + the implementation tags the brief shows + `ui-design` for a UI change + `long-context` |
| Scout | `investigation` + `speed` |
| Implementer | the unit's implementation tags + `testing`; + `debugging` on a retry |
| Reviewer | `code-review`; + `security-review` / `ui-design` by persona |
| Verifier | `verification` |

### Mode (proposal)

`budget` · `standard` · `premium`: a cost/quality preference.

- **Where it is set:** app default `standard`; project setting overrides it; a
  change can override it (on the Shaping review or the change dialog). Shaping
  sessions use the project's mode.
- **What it does:** it is sent to the decider with every request. The rules
  fallback applies it as:

| Mode | Model | Effort |
|---|---|---|
| `budget` | lowest sufficient tier, cheapest among the best-scoring peers; `frontier` only when nothing else fits | as derived, no raise |
| `standard` | lowest sufficient tier, best tag score | as derived |
| `premium` | one tier above the minimum when available, best tag score | one level above derived |

- Hard rules stay above the mode: user overrides win; fallback never goes to
  `frontier`.

### Chat messages (decided)

Every message the user writes in the project chat goes through the
orchestrator, including a reply under a message about a change: the replied-to
message counts as a reference, and the orchestrator forwards the text verbatim
to that change. The orchestrator writes every chat message to the user (results,
what waits for the user, answers about a change), based on the changes'
reports; a main agent writes only its one-line acknowledgement. Questions and
gates are requests (dialogs), not chat messages. To talk to a main agent
without the orchestrator, the user writes from the change's dialog.

### Work profiles: tags on work, matched against tags on models (proposal)

Models carry **scores** per tag; work items carry **needs** per tag. Rules
compute the compatibility between them.

| Work item | Needs come from | Set by | Editable on |
|---|---|---|---|
| Shaping | fixed profile (investigation, specification, verification, writing) + tags of the sources | code | — |
| Change | the shaping brief: implementation areas, UI, data, security, size | shaping agent, through the brief tool | Shaping review |
| Unit | its files and kind (rules), plus the main agent's plan | code + main agent, through `plan_units` | Plan gate |
| Session | the work item's needs + the session kind's needs (table above) | code | the launch dialog (override) |

Each need has a weight: `core` (1.0) or `useful` (0.5). Each work item also has
a **required tier** (below).

Compatibility of a model for a session (rules fallback; also sent to Jev as
context):

```text
fit = Σ weight(tag) × score(model, tag) / Σ weight(tag)
```

A model is a candidate only when its tier is allowed (below) and `fit` is at
least a threshold (default 0.6). Among candidates the mode picks.

### Tier, mode and frontier (proposal; supersedes the mode table above)

**Tier of a model** = how much it knows (weights, training data): `basic`,
`broad`, `deep`, `frontier`. When Jev scores a model's tags it also assigns its
tier; the user can change it in the worker pool.

**Required tier of a work item** = the least knowledge the work needs:

| Work | Required tier (rules; Jev may raise it) |
|---|---|
| scout, verifier | `basic` |
| unit difficulty low | `basic` |
| unit difficulty medium, reviewer | `broad` |
| unit difficulty high, change main session, Shaping | `deep` |
| work marked as needing rare expertise | `frontier` |

**Mode** = how the project trades cost for quality. Set **per project only**;
a change applies immediately to every session opened afterwards (running
sessions keep their model).

| Mode | Tier used | Choice among candidates | Effort |
|---|---|---|---|
| `budget` | exactly the required tier; one below for scouts and verifiers when a candidate fits | cheapest candidate | derived, capped at `high` |
| `standard` | exactly the required tier | best `fit`, then cheaper | derived, capped at `xhigh` |
| `premium` | the required tier or one above | best `fit` | derived + one level, up to `max` |

Cost effect, for the same work: `budget` never pays for a tier above the
minimum and keeps effort low; `standard` pays only the minimum tier but
prefers the best fit; `premium` may pay one tier more and more thinking.

**Frontier is a project switch** (off by default):

- Off: `frontier` models are never candidates; work whose required tier is
  `frontier` uses `deep` and the timeline shows a warning.
- On: `frontier` models are candidates when the required tier is `frontier`, and
  in `premium` mode as the "one above" `deep`.
- A fallback never moves to `frontier`, whatever the switch.

Change-level mode override is dropped (decided).

### Tier and effort are independent (decided; supersedes "Tier, mode and frontier")

- **Tier rates models only**: how deep a model's knowledge is (weights,
  training data): `basic`, `broad`, `deep`, `frontier`. Assigned by Jev when it
  scores the model, editable by the user. **Work items have no tier.**
- **Effort rates a session's care**: how carefully and thoroughly it works
  (thinking, tool calls, checking): `low` … `max`. Derived from the work.
- Neither decides the other: a choice of model never changes the effort, and an
  effort never changes the model.

**Choosing the model (proposal):** from the work's tag needs only.

1. Candidates: enabled, a free slot, tier allowed by the project (below),
   `fit` ≥ threshold.
2. The mode's **tier policy** picks among candidates (below).
3. Peers: least busy, then least recently used; with `reviewerIndependence` on,
   reviewer ≠ implementer model.

**Choosing the effort (proposal):** from the work's care factors only.

| Factor | Effect |
|---|---|
| session kind | scout `low` · implementer, verifier `medium` · reviewer, Shaping `high` · main session per phase: define and plan `high`, build `medium`, ship `medium` |
| unit difficulty | low −1 · high +1 |
| risk tags (`security`, `data`, migration) | +1 |
| attempt number | +1 per failed attempt |
| change priority `urgent` | none (urgency is about order, not care) |

Clamped to the model's supported range, then to the mode's **effort ceiling**.

**Mode** (per project) = two separate cost knobs, neither reading the other:

| Mode | Tier policy (model cost) | Effort ceiling (thinking cost) |
|---|---|---|
| `budget` | the **lowest** allowed tier that has a candidate | `high` |
| `standard` | the best `fit`; on a tie, the lower tier | `xhigh` |
| `premium` | the best `fit`; on a tie, the higher tier | `max` |

**Frontier switch** (per project, off by default): when off, `frontier` models
are never candidates.

### Effort and mode, aligned with pi-jev-pilot (decided; supersedes the effort and mode tables above)

Source: pi-jev-pilot `docs/domain-model.md` (WorkerDecision), `docs/jev-questions.md`
(`effort`, `risky` rubrics), `docs/usage-guide.md` (modes), ADR 0008 and 0010.

**Effort depends on the work only**, never on the model, the tier or the mode.

- Decided per launch (and per significant turn of a long session) with the
  pi-jev-pilot `effort` rubric: `low` (a lookup, a one-line change) · `medium`
  (an ordinary, well-specified change) · `high` (several steps with tracing,
  tests, a careful review) · `xhigh` (design across components, unknown cause,
  refactor with many dependents) · `max` (a failure that resisted earlier
  attempts, or a costly hard-to-undo mistake).
- **Risk floor:** work judged risky (`risky` rubric: it acts on a real system
  with lasting effect) is raised to at least `high`.
- **Ceiling `xhigh`** on what is decided, for every mode and model.
- Clamped to what the chosen model supports.
- Rules fallback (no decider): the same rubric approximated from the work
  profile (session kind, unit difficulty, risk tags, attempt number), capped at
  `xhigh`.

**Mode decides the model tier only**, as a **target mix** of tier-routed
launches (pi-jev-pilot ADR 0008):

| Mode | `basic` | `broad` | `deep` | `frontier` cap |
|---|---|---|---|---|
| `budget` | 50% | 40% | 10% | 0% |
| `standard` | 20% | 53% | 26% | ≤ 1% |
| `premium` | 0% | 50% | 47% | ≤ 3% |

- Each launch gets a **knowledge score** (how deep the knowledge it needs is;
  pi-jev-pilot tier rubric, never effort). Cut points recomputed from the
  latest launches turn scores into tiers so that the mix stays near the target.
- Within the tier, the model with the best `fit` on the work's tags is chosen;
  peers share the load.
- The `frontier` cap applies only when the project's **frontier switch** is on;
  otherwise it is 0%.
- Mode is a project setting; a change applies to sessions opened afterwards.

### Jev decides; rules are only the fallback (decided; overrides the rule steps above when a decider answers)

When a decider in the decider list answers, **its answer is the decision**. No
rule runs before it to narrow, score or pre-pick, and none runs after it to
raise, cap or replace its answer.

| Step | With a decider | Without one (none enabled, or all failed) |
|---|---|---|
| Eligibility (code, facts only) | models that exist, are enabled, have a free slot, and are allowed by the project's frontier switch | same |
| Context | everything else is **context in the request**: work profile and tags, mode and its target mix, recent mix, risk signals, attempt history, models already tried, which model implemented the work under review, each candidate's tier, tag scores and cost, the allowed effort options (`low` … `xhigh`) | — |
| Decision | the decider picks **model** and **effort** | rules: `fit`, mode tier policy, effort from the work profile, risk floor, reviewer ≠ implementer when `reviewerIndependence` is on |
| Validation (code) | the answer must name an offered candidate and an offered effort; otherwise the next decider is asked, then rules | — |
| After | the user's explicit override on a change, unit or launch wins | same |

- The effort ceiling `xhigh` is expressed by **offering** only `low` … `xhigh`
  to the decider, not by clamping its answer. Clamping to the model's supported
  range happens only if the model cannot run the level, and is recorded.
- Mode, frontier policy, reviewer ≠ implementer and the `reviewerIndependence`
  setting reach the decider as context; it may weigh them.
- Every decision records the decider, its answer, and, for the rules fallback,
  the rule that decided.

### Confirmed

The capability tags (14 capabilities, 4 operating traits), work profiles and
the `fit` formula are confirmed. With a decider they are context; they decide
directly only in the rules fallback.

## Round of decisions (2026-12-06)

### Spec bootstrap (decided; replaces "import existing specs" and project init)

A **Spec bootstrap** investigates the current codebase and generates the
durable docs (product, constraints, glossary, decisions, capability specs).
It runs:

- when a project is added (no specs, third-party specs such as
  `openspec/specs/`, or pi-livespec `specs/`);
- on demand, to **regenerate** the project's own durable docs from the code.

Existing specs of any format are **evidence, not authority**: the code decides
what the system does today; a spec that disagrees with the code is reported as
a drift finding. Process details: open question.

### Agent isolation (direction)

No container or VM, nothing installed on the machine. Simple measures only:
agents get no forge token in their environment; each clone has
`remote.origin.pushurl` set to an unusable value, so an ordinary `git push`
from an agent fails while the application pushes with an explicit URL and
token; the application notices forge objects it did not create (a PR or push
on a `livespec/*` branch) and shows a warning. Agents are told in their role
prompt that pushing and forge writes belong to the application.

### PR and merge (decided)

Single-user workflow. Review happens in the workflow's review phase, not on the
PR. The PR is the **ship step**: it exists to run CI and to merge. Review
findings are not posted to the PR. Reviews and comments from other people on
the PR are not handled in v1. The merge rules are in
[01-workflow.md](01-workflow.md#ship-pr-and-merge).

### Fix without a spec change (decided; replaces the small-fix lane rule)

No size limit. The only condition is **no change to the durable docs**. Flow:
work → Verify and review pass → PR → CI passes → the user merges. A fix that
turns out to need a spec change becomes a change.

### Fix loop and escalation (decided)

Applies to a unit's failed `Verify` and to review findings on a unit: one budget
of **5 rounds** per unit. A round is one finish receipt of the unit. Re-reviews
always run in a **fresh** reviewer session.

| Round | Session | Model | Effort |
|---|---|---|---|
| 1 | **new** implementer session | decider | decider |
| 2–3 | **resume** the implementer session of round 1 | unchanged | unchanged |
| 4 | **fresh** implementer session | the decider chooses among models **one tier or more above** the implementer's tier only; if the implementer is already at the highest allowed tier (`deep` with frontier off, or `frontier`), the highest allowed tier | decider; at the highest allowed tier: `xhigh` |
| 5 | resume the round-4 session | unchanged | `max`, set directly, no decider |
| after 5 | — | — | **Stuck** request to the user: raised after a red round 5; after a green one with a finding still open, raised by the next refused `start` |

The fresh session of round 4 gets the brief, the report of every earlier round
and the open findings ("a prior implementer attempted this N times; you own it
now").

### Session reuse and prompt cache (decided direction)

Cache misses re-bill the whole prompt, so sessions are designed to keep cache:

- **Stable prefix:** every session of the same role and model starts with the
  same system prompt, tool set and skill list (role → protocol → flow skills),
  and only then the task; nothing varying comes before the task. Subagents of
  one role reuse the provider cache across sessions.
- **No model switch inside a session** (already decided).
- **Inputs are appended**, never edited into the system prompt.
- **Resume instead of recreate:** fix rounds 2–3 resume the implementer; the
  main session of a change lives across phases; after an app restart sessions
  are resumed, not recreated.
- **Warm while waiting:** pi's `cacheWarming` (`idle`, up to 30 minutes)
  keeps eligible sessions warm between turns; the application prefers giving a
  freed slot to a session whose cache is still warm.
- **Measured:** cache read and write tokens are recorded per step and shown per
  change and per model, so a drop in hit rate is visible.
- **Effort change inside a session breaks the message cache** on many models
  (Anthropic: changing thinking or effort invalidates cached messages unless
  the model supports per-message effort; OpenAI keeps the cache with
  `supportsMidConvoEffort`). See "Effort change and prompt cache (decided)" below.

### Effort change and prompt cache (decided)

Evidence (2026-12-06): pi 1.8.0 model registry
(`pi-ai/dist/providers/data/*.json`, `compat.supportsMidConvoEffort`) and
pi-jev-pilot's host-seams spike Q8 (`claude-code/claude-haiku-5-5`, low → high,
no cache loss, one run).

| Provider | Keeps cache on an effort change | Loses it |
|---|---|---|
| Anthropic | Opus 5, Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.1, Fable 5.2 | Fable 5, Sonnet 5, every 4.x model |
| OpenAI (Responses and Codex) | GPT-6 Sol, Luna, Astra; 6.1 Sol, Terra; 6.2 Sol, Astra | GPT-5.x, o3, `-healthcare` and `-cyber` variants, `chat-latest` |
| Google Gemini | none flagged by pi | all, including Gemini 4 (status unknown: treated as losing) |
| Through GitHub Copilot | the same Claude 5.5 / Fable 5.1+ and GPT-6 models | Gemini, Grok, Kimi, MAI and older models |

Rules:

- Every pool model has a trait **`effort-change-breaks-cache`**. It is unset by
  default, and only models known to lose the cache are flagged: first from pi's
  registry (a known provider whose `supportsMidConvoEffort` is not `true`; absent counts as losing), then
  confirmed or corrected by the decider when it scores the model, and the user
  can edit it. An agent other than pi, or a model outside the registry, stays
  unset.
- A long-lived session (change main session, Shaping) changes effort between
  steps **only** when its model is not flagged. Otherwise its effort is fixed at
  creation; the decider is asked once, when the session is created.
- The fix loop's round 5 sets `max` regardless (last round).
- Measured cache reads and writes per step confirm the trait in use; a cache
  loss right after an effort change flags the model for review.

## Spec init as a change (decided)

Initialising or regenerating the durable docs is a **spec-init change** (a
change has no kind), created from a template:

- **Where it comes from:** offered once when a project is added; available any
  time as "Init specs" in the project settings, next to the project's
  maintenance actions (not on the board).
- **Template content (context package):** the goal (investigate the current
  codebase and write the durable docs: product, constraints, glossary, decisions,
  capability specs), the sources found in the repository (`openspec/specs/`,
  `specs/`, READMEs, ADRs) marked as evidence, not authority, and the rule that
  the code decides current behavior and any disagreement is a drift finding.
- **Flow:** the normal change flow, adapted: define = the main agent proposes the
  capability map and the user approves it; then the docs are written per
  capability with scouts gathering evidence; the user reviews them on the Define
  gate; there are no code units (the plan has documentation units verified by
  the spec validator); review and ship as usual.
- **Result:** on merge, the delta becomes the new version of every durable doc in
  SQLite and `specs/` is exported, as for any change (the same outcome as
  pi-livespec's init plus drafting).
- Reference for the investigation steps: pi-superspec `/opsx-generate-specs`.
