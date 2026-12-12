## Design Summary

**Intent.** The Change aggregate is the backbone every later workflow change
builds on (`shaping` #22, `requests` #23, `units-and-evidence` #24,
`orchestrator` #44, `spec-init` #48, `ui-board` #51, `ui-timelines` #56). It
owns a change's identity, its lifecycle through the phases of its pinned
workflow pack, its derived status, its priority and dependencies, the scope
rule, and the timeline of what actually happened. Source: issue #21 and
`01-workflow.md` §5, §7 (names), §8 (scope rule), `10-user-and-web-ui.md`
(timeline, priority, dependencies, derived status), `30-platform.md` §1b, §4.

**The flow follows the situation, not a type declared up front.** There is one
kind of change. A change runs through the phases of the pack it pinned at
Start, and what happens in each phase is decided by recorded facts, not by a
label. A fix that changes no spec simply has no spec steps; a fix that turns
out to need a spec change goes back to define and gains them. Nothing has to be
converted.

### Lifecycle

```text
created (not started) --Start--> phases of the pinned pack --> merged -> done
      |                                                          
      +-- Abandon (any time before merge) --> abandoned
started: Pause / Resume, Interrupt, new main session with handoff
```

- **Create**: not started, with a name, priority (default `normal`),
  `dependsOn`, an optional `followUpOf`, and a context package (the main
  session's first Input). Created by Shaping approval, by a finding's
  `new-change` disposition, or by a template such as spec-init (#48).
- **Start** (user only): refused while a dependency is not merged and the
  project's `dependencyBlock` is `start`; pins the pack version resolved by
  `workflow-packs`; opens the main session and delivers the context package.
- **Pause / Resume**: no new work is dispatched while paused; running steps
  finish. **Interrupt**: cancels the main session's current turn and stops its
  subagents; not a failed attempt. **New main session**: the old session writes
  a handoff, the new one starts from it plus the change's records; unread
  Inputs move to it.
- **Abandon**: any time before merge; the name stays taken forever; changes that
  depend on it stay blocked.
- **Merge** is recorded on the change (done); dependents become ready.

### Moving between phases

```text
define -> plan -> build -> review -> ship
   ^        ^       ^        |
   +--------+-------+--------+   return: to any earlier phase, validated
            next: exactly one phase forward, never a jump
```

- **`nextPhase`** works like `opsx-continue`: it checks the exit conditions of
  the current phase; when something is missing it refuses and lists every
  missing item (what is open, and why); when all hold it moves exactly one
  phase forward in the pinned pack and records a timeline row. It takes no
  target, so it cannot skip ahead.
- **Exit conditions per phase** (each read through a port; the data belongs to
  the owning change):

  | Phase kind | Exit condition |
  |---|---|
  | `specify` (define) | no spec delta → moves to plan in one call, no Define gate; with a delta → Define gate approved, the phase's checks pass; every finding of a spec review closed when the pack ran one |
  | `plan` | Plan gate approved (or passed by `on-escalation`), checks pass; every finding of a plan review closed when the pack ran one |
  | `build` | every unit done |
  | `review` | the pack's checks pass (for agent-skills `review-clean`: latest round at `HEAD`, every finding closed) |
  | `ship` | Ship gate approved |

  When the change's `dependencyBlock` is `build` and a dependency is not merged,
  entering `build` is refused with that reason.
- **`returnToPhase(phase, reason)`**: allowed to any earlier phase of the pinned
  pack, never to the current or a later one; refused when the change is not
  started, closed or paused, or the reason is empty. A return adds a new
  timeline row with its iteration number and reason; gates from the target
  phase on must be approved again.
- **Change iterations cap 3** (as designed): a return to define after the plan
  is approved counts as one iteration. Past the cap the return is not refused:
  a Stuck request is raised for the user to decide.

### Review findings are never orphaned

Which reviews run is entirely the pinned pack's choice; the core adds none. A
strict pack such as superpowers reviews every step; looser packs such as
addyosmani's agent-skills or mattpocock's review less. The bundled agent-skills
pack has a `review` phase before `ship`, so its changes are reviewed before
shipping simply because `nextPhase` follows that flow.

The rule is the same wherever a review ran: **when a review round ran in a
phase, every finding of that round must be closed before a re-review and before
the phase can be left. A phase where no review ran has no findings and passes.**
Agreed in this brainstorm and handed to the owning changes (issues updated, see
Key Decisions). A finding
closes with exactly one disposition: `fixed` (with evidence), `rejected` (a
reason, plus the verification result when the agent chose to verify),
`moved-to-change`, `new-change` or `needs-shaping`. The main agent is not forced
to fix code itself; fixing runs through the unit's build mode and fix loop.
This change's part: `nextPhase` follows the pinned flow and refuses while a
finding of a review that ran in the phase is open (through the exit-check
port), and change creation supports `new-change` (context package, `dependsOn`
or `followUpOf`).

### Derived status, priority, dependencies

- Status is derived on read from the change's state plus status signals read
  through ports (open human requests, live worker session, external waits such
  as CI or a PR awaiting merge, ready work without a slot, system problems,
  unmerged dependencies). First match:
  `waiting-for-you` > `blocked` > `paused` > `running` > `waiting-external` >
  `queued` > `ready`; closed: `done`, `abandoned`. Every applying reason is
  listed, not only the winning one.
- Priority `urgent | high | normal | low`; among started changes, slots go by
  priority, then by start time (earlier first). Changing priority never
  interrupts a running unit.
- `dependsOn` between changes of the project; satisfied when the other change is
  merged; a cycle is refused.

### Names

Kebab-case, at most 41 characters, unique in the project forever (closed and
abandoned included). A taken name gets the next free `-2`, `-3`, … assigned by
the application, never by an agent.

### Scope rule

A pure table: change state × request class → `amend`, `amend (back to define)`,
`new change` or `ask`, exactly as `01-workflow.md` §8. The classification is an
agent's; applying the table is code.

### Reads for the UI and other aggregates

- `listChanges(projectId)`: every change with phase, derived status and every
  reason, priority, dependencies, in one call (no per-change status read).
- A project board version that every change event bumps.
- The timeline: one row per step (phase entered, returned, gate, session
  replaced, paused, …); repeated phases are new rows with iteration and reason.
- Pack holder source: started, not closed changes, so a project pack switch is
  refused while they exist.

### Goals, non-goals, anti-goals

- **Goals**: the acceptance criteria of #21 (suffix on a taken name, cycle
  refused, pin survives a project pack switch, status precedence and reasons,
  every scope-table cell), plus validated forward and backward phase moves.
- **Non-goals**: gates and their answers (#23), units, receipts and the fix loop
  (#24), findings and dispositions (#25), sessions and slots (`session-pool`),
  PR, CI and merge mechanics (`ship-and-merge`), spec-init template, name and
  one-open rule (#48), the doc-delta ban of a fix (#47), UI (#51, #56).
- **Anti-goals**: a status anyone can type; a label that forces steps the work
  does not need; a phase jump forward; a finding silently left behind.

## Alternatives Considered

### Alternative A: Derived status on read (chosen)
- **Approach**: a pure function computes status and reasons from the change's
  state and status signals read through ports; each signal source is read once
  per project for `listChanges`.
- **Pros**: state is never stored twice and cannot drift from facts; signals
  owned by changes not built yet are in-memory fakes behind ports.
- **Cons**: every list read queries each signal source (one query per source,
  not per change).
- **Why chosen**: matches "state is derived from recorded facts" and works
  before the signal owners exist.

### Alternative B: Stored status projection
- **Approach**: a status column updated by projectors from events.
- **Pros**: cheapest reads.
- **Cons**: signals from aggregates that do not exist yet have no events to
  project; the stored value can diverge from the facts.
- **Why not chosen**: breaks the derived-state principle and needs every future
  change to feed it.

### Alternative C: Change kinds (`normal`, `spec-init`, `fix`)
- **Approach**: a kind fixed at creation selects steps and rules.
- **Pros**: an explicit label for the board and tools.
- **Cons**: the label is declared before the work is known; a fix that needs a
  spec change makes it wrong and needs a conversion; it adds a decision layer
  between the pack (how) and the context package (what).
- **Why not chosen**: the flow should follow what actually happens; recorded
  facts (a spec delta exists or not) already decide which steps apply.

## Agreed Approach

Alternative A, with no change kinds: one change type whose steps follow its
pinned pack and its recorded facts; `nextPhase` validates and moves one phase
forward, `returnToPhase` validates and moves back to any earlier phase; review
findings are closed, never orphaned.

## Key Decisions

1. **No change kinds (departure from issue #21's scope line "Kinds: normal,
   `spec-init`, fix without spec change").** The flow follows the situation.
   spec-init is a change created with a base name and a template context package
   (#48); a fix without a spec change is a change that writes no spec delta (#47
   decides how the ban on a doc delta is expressed).
2. **`nextPhase` validates and moves exactly one phase forward;** it lists every
   missing exit condition when it refuses. In define, no spec delta means the
   change moves to plan in one call with no Define gate.
3. **`returnToPhase` may target any earlier phase,** validated (in the pinned
   pack, earlier than current, change started and open and not paused, reason
   given); never a later phase.
4. **Change-iterations cap 3 kept;** past it a Stuck request is raised, the
   return is not refused.
5. **Which reviews run is the pack's choice** (spec, plan, unit and
   whole-change review alike; agent-skills reviews before ship because its flow
   has a `review` phase). **Wherever a review ran, its findings are closed** before a re-review and before leaving
   the phase; no review means no findings and the phase passes. `rejected` needs
   a reason and, when the agent chose to verify, the verification result;
   verifying is the agent's call. An *advisory* reviewer only means its verdict
   does not block; its findings still close. This changes the meaning of
   "advisory" in `01-workflow.md` §5.
6. **Ownership of the findings rules** recorded on the issues (bodies updated on
   2026-12-12): `review-findings` #25 (dispositions, re-review only after the
   round is closed, every severity, every phase), `units-and-evidence` #24 (a
   unit is done only with its findings closed; fixing is a fix-loop round),
   `requests` #23 (Define and Plan gate requests refused while a finding of that
   phase is open). The issue bodies are rendered from `scripts/design/briefs.ts`;
   this change mirrors the additions there and in `04-change-briefs.md` so a
   later render does not drop them.
7. **Existing specified requirements touched**:
   - `domain-contracts` › Domain event catalog: new change events are needed so
     every change event can bump the board version (for example priority,
     dependencies, phase return, session replaced). This alters a specified
     requirement; the delta adds them.
   - `domain-contracts` › Shared value types: `CHANGE_STATUSES` and `PRIORITIES`
     are reused unchanged.
   - `workflow-packs` › Pin resolution and Holder source port: used as specified;
     this change stores the pin and provides the change holder source, which the
     composition root binds instead of the empty source.
   - `project-settings` › Project settings defaults: `dependencyBlock` is read as
     specified.
   - `inputs` › Unread Inputs move to a replacement session: used as specified
     for a new main session.

## Open Questions

None for the user. Left to the builder (design.md): package layout and tables,
the exact new event names and payloads, port shapes for the status signals and
exit conditions, and the name truncation rule when a suffix would exceed 41
characters.
