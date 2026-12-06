# Agents: project orchestrator, change main agent, subagents (DRAFT)

Status: draft, being discussed. Modelled on how pi-livespec works today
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
  Sessions are listed on the change page; one is active.
- The change page shows the main session's live progress (messages, tool calls,
  subagent dispatches) next to the timeline.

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
