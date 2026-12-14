## Why

The decider chooses tier, model and effort at launch without knowing the work: the request carries role, phase, tag needs and candidates, and its questions name options with no meaning. Every change main session in one phase sends almost the same state, so scores cannot separate work items and tuning (#148) cannot fix it, since it recalibrates scale, not order. Giving the decider the work and a fixed scale makes launch scores follow the work's content.

## What Changes

**Session decision request**
- From: role, phase, needs, mode, target mix, risk signals, attempt, tried models, implementer model, candidates, offered efforts and tiers.
- To: the same plus a bounded **work brief** (markdown) and typed **work facts** (difficulty, files, fix round, persona, risky, priority); the target mix is no longer sent.
- Reason: the decider must judge the work itself, in absolute terms, not against the mode's target distribution.
- Impact: additive on `SessionDecisionRequest`; the System One wire state changes (new `brief` and `work`, no `targetMix`).

**Questions asked at launch**
- From: `tier`, `model`, `effort` with criteria that only repeat the option name.
- To: one shared instruction that defines tier as needed capability, effort as needed care and model as fit, and anchored criteria for each tier and effort option, under a versioned rubric.
- Reason: fixed anchors keep the order of scores stable across sessions.
- Impact: System One answers change in meaning, not in shape.

**Work brief builder and session storage**
- A pure builder in `@livespec/decider` renders the brief per work kind (change main, Shaping, implementer, reviewer, verifier, scout) with a 4000-character bound and truncation by section priority.
- Opening a session takes an optional brief; the pool stores it with the session, keeps it on replace and reopen, and sends it at launch.
- The change main session is opened with its change's brief (name, summary, references, notes; the phase is a typed fact). Shaping and subagent openers do not exist yet; they fill their brief in #180, #43 and #39.

**Records and tuning**
- A session decision record keeps the rubric version and the brief length (never the brief text).
- Tuning windows take session decision samples only from the current rubric version, so a rubric change does not mix two scales.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `domain-contracts`: *Decider decisions*: a session request may carry a work brief and work facts.
- `decider-rules`: new requirement *Work brief* (sections per work kind, bound, truncation).
- `decider-system-one`: *Request context*: brief and facts sent, target mix no longer sent, shared instruction and anchored criteria under a rubric version.
- `decider-tier-scoring`: *Session decision record*: also holds the rubric version and the brief length.
- `decider-tuning`: *Tier window* and *Effort window per phase segment*: only session decisions of the current rubric version give samples.
- `session-pool`: *Opening a session*, *Session decision*, *Main sessions for changes*: the brief is taken, stored, kept on replace and sent at launch; the change main session is opened with its change's brief.

## Impact

- Code: `packages/contracts` (decider port types, fake), `packages/decider` (brief builder), `packages/decider-system-one` (wire, request, rubric, records, store, tuning window filter), `packages/session-pool` (open, store, reopen/replace, launch request), `apps/web` composition (`main-session-request.ts`).
- Data: two additive migrations: `sessions.brief` (nullable text) in module `sessions`; `decider_decisions.rubric_version` and `brief_chars` (nullable) in module `deciders`.
- External: System One decider entries receive the new state and criteria; no change to the transport or answer shape.
- Measurement: the creation-vs-first-milestone gap of #148 has no data until #181; compare per rubric version.
- Follow-ups: #180, #181, #182, #183, #184; openers in #43 and #39.
