## Design Summary

`model-pools` gives the workbench its two pools of models and the slot accounting that decides
which of them can take a new session. It is the source of candidates for `decider-rules` (#35),
`decider-system-one` (#36), `session-pool` (#42) and `orchestrator` (#44). Scope, out of scope and
acceptance criteria come from issue #34 and the owner clarification on it (2026-12-07); they were
not reopened.

**Why:** models are chosen per session by the decider list (D24) and the prompt cache drives cost
(D27). Both need one registry that knows which models exist, how good and costly each is, whether
an effort change breaks its cache, and whether a slot is free.

**Orchestrator pool.** Models reachable through pi-ai (`provider/id`, with notes). The project
orchestrator runs on pi-durable inside the app, so these models are not behind an ACP agent. A
project picks one when it is added (`orchestratorModel`, already specified in `project-settings`).

**Worker pool.** ACP agents (pi through pi-acp, others), each with a command, args, a skill
delivery method (`flag`, `project-dir`, `inline`, as in `30-platform.md`) and a session limit.
Adding or refreshing an agent runs a start check (`initialize`) and discovers its models from the
`model` config option of `session/new` and its thinking levels from the `thought_level` option
(the options `pi-acp` already advertises: `pi-acp` spec, "Model and thinking-level options").

**Per model.** Tier (`basic`, `broad`, `deep`, `frontier`), scores on the 14 capability tags and 4
operating traits, cost, the cache trait, an optional session limit and an enabled flag. Jev assigns
tier, scores and the trait; the user can edit them.

**Cache trait (owner clarification on #34).** The trait is **`effort-change-breaks-cache`**, which
replaces `effort-change-keeps-cache`. It is unset by default (an effort change keeps the cache).
It is seeded from pi's model registry: a model is flagged where `compat.supportsMidConvoEffort` is
not true and its provider is one known to lose the cache (Anthropic 4.x, Sonnet 5 and Fable 5;
OpenAI GPT-5.x and o3; Gemini). The decider and the user can correct it, and a measured cache loss
after an effort change sets it. Recon on pi-ai 1.8.0 found no model with an explicit `false`; the
flag is `true` or absent, so seeding has to use the provider list.

**Slots.** Limits per agent and per optional per-model limits, together with the app limits that
already exist (`totalSessions`, `shapingSessions` in app settings). A candidate is offered only when
every limit that applies to it has a free slot. Slots are held per session and freed when the
session ends.

**Contract alignment.** `domain-contracts` already ships `DeciderPort.scoreModel` with
`effortChangeKeepsCache: boolean | "unknown"` (requirement "Decider decisions"). This change
**alters that specified requirement**: the scoring answer carries the inverted
`effort-change-breaks-cache` trait instead. No consumer is built yet (#36 is wave 7).

**Not in this change:** the decider call rules, dedupe and confidence bars (#36); milestone
detection, turn-boundary timing and spawning real sessions (#42); the pools settings UI (#57);
skill materialisation (`skill-library`); push isolation for agents (`session-pool`).

## Alternatives Considered

### Alternative A: Pools as a static config file
- **Approach**: agents and models listed in `config.toml`, read through `AppConfig`.
- **Pros**: no tables; easy to read.
- **Cons**: discovery, Jev scores, user edits and the measured cache flag are runtime data that
  change often; `AppConfig` is a read-once bootstrap value (D29).
- **Why not chosen**: the pools are edited while the app runs and must survive restarts with history.

### Alternative B: Discovery owned by `session-pool`
- **Approach**: `model-pools` stores only records; `session-pool` (#42) runs the ACP handshake.
- **Pros**: one ACP client in one place.
- **Cons**: the acceptance criterion "models are discovered from a fake ACP agent" would move out of
  this change; #35 and #36 would be blocked on #42 for real candidates.
- **Why not chosen**: discovery is explicitly in scope here, and it needs only a short-lived probe,
  not a session pool.

### Alternative C: Map the old contract instead of changing it
- **Approach**: keep `effortChangeKeepsCache` on `DeciderPort` and translate inside `model-pools`.
- **Pros**: no change to `domain-contracts`.
- **Cons**: the public contract keeps a trait the owner retired; every later consumer translates.
- **Why not chosen**: changing it now costs one small delta; no consumer exists yet.

## Agreed Approach

A new package `@livespec/model-pools` with its own SQLite module (Alternative A rejected) that
owns both pools, discovery through a probe behind a port (Alternative B rejected), trait seeding
from pi's registry behind a port, and an in-memory slot ledger. `domain-contracts` is updated in
the same change so the scoring answer carries `effort-change-breaks-cache` (Alternative C rejected).
The user approved this in the brainstorm.

## Key Decisions

- The trait is `effort-change-breaks-cache`, unset by default; this change modifies the
  `domain-contracts` requirement "Decider decisions" and its validation to match (user approved).
- A new exact-pinned dependency `@agentclientprotocol/sdk` for the ACP probe, the client named in
  `30-platform.md` (user approved).
- Acceptance tests discover models from a fake ACP agent that is a real stdio process.
- Proposals (agent's calls, user did not object):
  - A newly discovered model starts disabled; the user enables it.
  - A refresh never deletes a model. A model no longer advertised is marked unavailable, and the
    user's edits are kept.
  - Thinking levels are discovered per model, by switching the `model` option inside the probe
    session.
  - A model without a tier is not offered as a candidate.
  - The slot ledger also enforces the app's `totalSessions` and `shapingSessions`.
  - Orchestrator models use a reserved agent id `pi-ai`, so `orchestratorModel` stays a `ModelRef`.

## Open Questions

- None.
