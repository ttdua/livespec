## Why

A pool that has no eligible model in the tier a session needs stops the work: a low unit, a scout or a verifier cannot run without a `basic` model, although stronger models are enabled. The build halts or the session waits, and the user has to change the pool. A launch that does wait is not tried again when a model is enabled, and it asks the decider again at every scheduler run. This has to work before `mcp-tools-change` (#40) lets agents dispatch many sessions. Issue #368, with #363 merged into it.

## What Changes

**Empty tier**
- From: `allowTierDown` (default off) allows only a move to a lower tier; without it the launch gets `no-candidate`.
- To: `emptyTier` is `up` (default) or `down`: the direction tried first. The other direction is used when the first has no model. Never to `frontier`.
- Reason: one missing tier must not stop the work.
- Impact: **BREAKING** for the project settings: `allowTierDown` is replaced. Stored `true` reads as `down`; `false` or a missing value reads as `up`, so existing projects may use a more expensive model where they stopped before.

**Busy tier**
- From: a tier whose models are all busy is treated like an empty one.
- To: it is waited for; only a tier without any eligible model is empty.
- Reason: a busy model must not be replaced because it is busy.
- Impact: non-breaking.

**Weak fit in the rules**
- From: with `allowTierDown` on, the rules also leave a tier whose models fit badly.
- To: the rules leave a tier only when it is empty, as the decider path does.
- Reason: one rule for both paths.
- Impact: behaviour change for projects with `allowTierDown` on.

**Waiting launches**
- From: enabling a model starts nothing; every scheduler run asks the decider again; a decided model that was disabled meanwhile is still used.
- To: a change of the worker models, the settings or the tier cut points tries the waiting launches, and a failed scheduler run no longer blocks later ones; the decider is asked again only when the inputs changed; a chosen model that is no longer eligible is decided again.
- Reason: acceptance criteria of #368.
- Impact: non-breaking.

Two requirements are replaced under a new name because their meaning changes: `decider-rules` › "Model choice by rules" becomes "Used tier" and "Model choice in the used tier", and `decider-tier-scoring` › "Empty tier on the decider path" becomes "Used tier on the decider path" and "Answer without a tier to use". Their scenarios about `allowTierDown` off and about never moving up end on purpose.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `decider-rules`: the model choice follows `emptyTier` in both directions and waits for a busy tier; `tier-up` does not raise the effort. With `reviewerIndependence` on, a reviewer decided by the rules moves to another tier, or waits for a busy model, before it uses the implementer's model.
- `decider-tier-scoring`: the decider path follows `emptyTier`, waits for a busy tier and records `tier-up`.
- `decider-system-one`: a valid answer whose tier is busy ends as `no-candidate` without the rules; one scenario of "Risk block" no longer names `allowTierDown`.
- `decider-tuning`: a decision that chose no model enters no tuning window, and a session decided more than once enters with its latest decision.
- `project-settings`: `emptyTier` replaces `allowTierDown`, with the reading of older stored values.
- `session-pool`: waiting launches are tried on changes, ask the decider once per set of inputs, and check a chosen model again.

## Impact

- Packages: `contracts` (type `EmptyTier`), `projects`, `decider`, `decider-system-one`, `session-pool`; composition in `apps/web`.
- Stored data: no migration; older project settings are upgraded when read.
- Docs: `docs/design/workbench/01-workflow.md`.
- No screen changes, so no user journey. The settings screen for `emptyTier` belongs to #58.
- Out of scope: telling the user or the dispatching session that a scout, main or Shaping launch has no model at all.
