## Design Summary

**Intent.** Every agent session the workbench starts (orchestrator, Shaping,
change main agent, scout, implementer, reviewer, verifier) needs instructions.
Cache misses re-bill the whole prompt, so the instructions are split by how
long they stay the same, and the stable part comes first and is byte-identical
across sessions (20-agents.md › Session reuse and prompt cache; 01-workflow.md
› Prompt cache). This change owns the instruction texts and their rendering;
it unblocks `orchestrator` (#44) and gives `session-pool` the texts to send.

**Settled by the issue (not reopened).** Protocol content (untrusted data, no
interactive tools, ask only through requests, never push, commit rules,
`get_status` each turn); texts for orchestrator (routing), Shaping, main agent,
scout, implementer, reviewer personas and verifier; one task packet format;
versioned texts; acceptance: same role, model and pack give a byte-identical
prefix, and only the task section varies between two tasks of one role.

**Changed from the issue, with the user's approval.** The issue's order
`role → protocol → pack skills → project shared skills → task` is replaced by
an order chosen from prompt-cache research (below): pack skills move out of
the prefix into the phase message, because the change main session lives
across phases and each phase has its own pack skills. Issue #41 should be
updated to match.

**Cache research (2026-12-12).**

- Anthropic: the cached prefix is `tools → system → messages`; changing tool
  definitions invalidates everything, changing the system prompt invalidates
  system and messages; a minimum token count applies.
- OpenAI: exact prefix match from 1024 tokens; `prompt_cache_key` routes
  related requests. Gemini 4: implicit prefix caching only.
- pi's system prompt renders `preamble → tools → rules → docs → addendum
  (--append-system-prompt) → project_context → skills → model → cwd`; `cwd`
  differs per worktree, so text shared across sessions must sit before
  `project_context`, i.e. in the addendum.

**Decision rule: where a piece of instruction belongs.** Ask in order; the
first yes decides:

1. Can code enforce it (a tool refuses, state validation)? → **code**. Texts do
   not restate the rule; they say how to read the refusal.
2. Does it change during the session's life (phase, iteration, task, return
   reason, open issues)? → **message**, appended, never in the prefix.
3. Would ignoring it cause harm even if no skill is read (trust, safety,
   irreversible actions, the turn start)? → **role prompt**, short and
   imperative.
4. Otherwise (a working method, needed only in some situations, long) →
   **skill**: a livespec core skill for how to work with livespec, a pack
   skill for the method of a phase. The role prompt only points to core skills
   by name; it never copies skill text.

**Pack and livespec: method versus the real work.** A workflow pack (today
`addyosmani/agent-skills`; later `obra/superpowers`, `mattpocock/skills`) says *how to think
and work*. livespec owns *the real work*: where outputs are stored, how the
user is asked, who approves, how phases move, commits and pushes. Pack skills
are written for an agent alone with a human and files, so they say "ask the
human", "stop and wait for approval", "save SPEC.md / tasks/plan.md", "run
/build", "git push" (all found in the bundled `addyosmani/agent-skills`). The rule:

- **Where a pack skill and livespec disagree on the real work, livespec wins.**
  The role prompt states this once, for every pack.
- **Core maps generic intents to livespec, per phase kind.** Every phase
  message carries an "Outputs in livespec" section owned by the core and keyed
  by phase kind, never by pack: spec → `edit_spec_delta`, plan or tasks →
  `write_plan`, ask the human → `ask_question`, human approval →
  `request_gate`, never stop the turn to wait, never push. It must be enough
  on its own for any pack.
- **Pack-specific notes live in the pack's `fragments`** (already in the
  manifest schema, empty today), rendered as "Pack notes" in the phase
  message: what of this pack's method to skip or where it lands in livespec
  (for `addyosmani/agent-skills`: skip the Plan and Tasks steps of
  `spec-driven-development` in define). The core never names a pack.
- **Packs are named by their source repository** in every text and document
  (`addyosmani/agent-skills`, `obra/superpowers`, `mattpocock/skills`), never
  by a bare name such as `agent-skills` that could mean the repo, a skill or a
  generic term. The same holds where a user picks a pack (the project
  settings' workflow pack choice shows `owner/repo`). The pack id stored today
  (`agent-skills`) is unchanged; the settings label is a follow-up for the
  settings UI, not built here.
- **Pack skill texts are never edited or forked**; a new pack needs at most
  fragments, never a core change.

**Layers, widest sharing first.**

```
L0 tools        per role, the same in every phase                    ┐ shared by every
L1 role prompt  role/persona → protocol → core skill pointers         ┘ project and worktree
L2 runtime      project context, available skills, model, cwd   (pi / session-pool)
=== messages, append-only ===
L3 phase entry  phase prompt + the phase's pack skills (name, path) + facts;
                sent again on every entry, including returnToPhase
L4 task packet  subagents: the phase section + the task
```

**What each layer holds.**

- *Role prompt* (L1): who the agent is (and the reviewer persona), the
  protocol including the rule that livespec wins over pack skills on the real
  work, and the core livespec skills to read for the role. It depends only
  on the prompt version and the role (and persona).
- *Phase entry* (L3): for the change main agent, sent when a phase is entered
  (`change.phase-entered`, `change.phase-returned`): the facts (phase id and
  kind, iteration, gate, named checks, and for a return its reason as untrusted
  data), what the phase kind asks for and how it ends (gate request, then
  `nextPhase`), "Outputs in livespec", the pack's notes for the phase, and the
  pack's required and optional skills of that phase for the role with their
  paths. Skills come from `phases[].skills.main` for the main agent and from
  the matching `phases[].subagents[].skills` for a subagent; scout and verifier
  usually get none.
  Repeating the skill list on a return costs a few lines; skill bodies are read
  on demand.
- *Task packet* (L4): the same phase section plus the task fields in a fixed
  order; text from users and the forge is marked as untrusted data.
- *Core skills*: how to work with livespec, shipped with the texts and
  versioned with them: the working loop (`get_status`, report, requests, the
  phase loop with `nextPhase` refusals and `returnToPhase` with its Stuck cap),
  routing (`reply`, `command`, `attach`, `shape`) and Shaping.
- *Shared and agent-own skills*: listed by the runtime as available skills; no
  text names them, the agent decides when to use them.

**Goals.** Deterministic texts; one protocol for every role; texts follow the
tool tables of 30-platform.md › 2, the routing decisions of 20-agents.md ›
Revised routing proposal and the phase moves of `change-lifecycle`.

**Non-goals.** Sending texts to an agent, placing the role prompt in the
system prompt, materialising and delivering skills, choosing the model, cache
warming and metrics (`session-pool`, `pi-acp`, `skill-library`,
`usage-metrics`); the livespec MCP tools (`mcp-tools-*`); user-editable texts;
`inline` skill delivery (agents without skill support are not targeted).

**Anti-goals.** Anything session-specific (ids, dates, phase, model, paths)
in the role prompt; a text change shipped without a new version; a tool set
that varies by phase.

**Existing requirements involved (none altered).**

- `change-lifecycle` › Next phase, Return to an earlier phase, Change
  iterations cap, Gates on phase exit: the phase entry and the working skill
  describe these moves; code keeps enforcing them.
- `workflow-packs` › Pack manifest, Pack skills adapter, Bundled agent-skills
  pack (`addyosmani/agent-skills`): the phase's pack skills per role and its `fragments` come from the
  pinned pack version; the bundled manifest gains fragment data, no
  requirement changes.
- `skill-library` › Per-session skill set, Inline delivery: unchanged; the
  caller passes the materialised skill names and paths.
- `pi-acp` › Per-session tools and skills: has no system-prompt key today; the
  addendum placement needs a later `pi-acp`/`session-pool` change.
- `domain-contracts` › Shared value types: roles from `SESSION_ROLES`.

## Alternatives Considered

### Alternative A: Stable role prompt, phase and task as messages, core skills
- **Approach**: the four-step rule above; pure renderers for role prompt,
  phase entry and task packet; core livespec skills bundled with the texts.
- **Pros**: the longest cross-session prefix (tools + role prompt), one main
  session across phases, skill bodies read on demand.
- **Cons**: the agent must read core skills; mitigated by the role prompt
  naming them and keeping the harmful-if-ignored rules in the prompt.
- **Why not chosen**: chosen.

### Alternative B: Everything in the role prompt
- **Approach**: one long prompt per role with protocol, tool usage, routing and
  the phase loop; pack skills listed in the prefix.
- **Pros**: nothing for the agent to look up.
- **Cons**: the prefix changes with the phase or must list every phase's
  skills; long text re-read every session; duplicates pack methods.
- **Why not chosen**: breaks "only the task varies" for the main session.

### Alternative C: Texts as editable files or pack content
- **Approach**: role and protocol texts live in the data dir or the pack.
- **Pros**: tunable without a release.
- **Cons**: a pack could change the core protocol (30-platform.md › 4 forbids
  it); versions and byte-identical prefixes across installs are lost.
- **Why not chosen**: breaks the core/pack boundary and versioning.

## Agreed Approach

Alternative A, with the order chosen from the cache research and the decision
rule above. One prompt-set version covers role prompts, phase texts and core
skills; a test fails when any text changes without a version bump.

## Key Decisions

- The role prompt names no model, phase, path or id; "same model" is kept by
  the caller choosing the session.
- Tool sets are per role and never change by phase; phase limits are tool-call
  validation (owned by `mcp-server`).
- Pack `fragments` are rendered as the phase's pack notes; this change fills
  them for the bundled `addyosmani/agent-skills` manifest (data only, no schema change),
  which yields a new bundled pack version through the existing content hash.
- Reviewer personas (whole-change, security, performance, UI) are part of the
  reviewer role prompt.
- Delivery follows each harness's own rules: ACP sessions through what ACP
  and the agent adapter define (`session/new`, `session/prompt`), the
  orchestrator through pi-durable's own mechanism. This change only produces
  the texts; it does not invent a placement. Every skill and core skill is
  named together with its file path, so the agent reads the right file itself
  whatever the harness. For pi, the cache research suggests the system-prompt
  addendum; that choice belongs to `session-pool`/`pi-acp` and `orchestrator`.

## Open Questions

None.
