## Why

The decider chooses tier, model and effort at launch without knowing the work: the request carries role, phase, tag needs and candidates, and its questions name options with no meaning. Every change main session in one phase sends almost the same state, so scores cannot separate work items and tuning (#148) cannot fix it, since it recalibrates scale, not order. Giving the decider the work and a fixed scale makes launch scores follow the work's content.

## What Changes

**Session decision request**
- From: role, phase, needs, mode, target mix, risk signals, attempt, tried models, implementer model, candidates, offered efforts and tiers.
- To: the same plus a bounded **work brief** (a structured JSON object the questions point at by path) and typed **work facts** (difficulty, files, fix round, persona, risky, priority); the target mix is no longer sent.
- Reason: the decider must judge the work itself, in absolute terms, not against the mode's target distribution.
- Impact: additive on `SessionDecisionRequest`; the System One wire state changes (new `work` and `facts`, no `targetMix`).

**Questions asked at launch**
- From: `tier`, `model`, `effort` as Choice questions whose criteria only repeat the option name.
- To: `tier` and `effort` as System One **Score** questions (ordered levels) with structured instructions that define tier as needed capability and effort as needed care, and one anchored level object per offered tier and effort, under a versioned rubric; `model` stays a Choice.
- Reason: tier and effort are ordered scales; a Choice ignores order and leans toward its first option; fixed anchors keep the order of scores stable across sessions.
- Impact: the wire reads Score answers back into tier and effort probabilities, so `DeciderPort`, the tier and effort scores, cut points and tuning are unchanged; a compatible entry must support Score questions.

**Work brief builder and session storage**
- A pure builder in `@livespec/decider` builds the brief object per work kind (change main, Shaping, implementer, reviewer, verifier, scout), bounded per field and to 4000 characters of JSON, marked when cut.
- Opening a session takes an optional brief; the pool stores it with the session, keeps it on replace and reopen, and sends it at launch.
- The change main session is opened with its change's brief (name, summary, references, notes; the phase is a typed fact). Shaping and subagent openers do not exist yet; they fill their brief in #180, #43 and #39.

**Records and tuning**
- A session decision record keeps the rubric version and the brief size (never the brief).
- Tuning windows take session decision samples only from the current rubric version, so a rubric change does not mix two scales.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `domain-contracts`: *Decider decisions*: a session request may carry a work brief and work facts.
- `decider-rules`: new requirements *Work brief* and *Work brief bound* (fields per work kind, bounds, truncation mark).
- `decider-system-one`: *Request context*: brief and facts sent, target mix no longer sent, `tier` and `effort` asked as Score questions; new requirements for the rubric and for reading Score answers.
- `decider-tier-scoring`: *Session decision record*: also holds the rubric version.
- `decider-tuning`: *Tier window* and *Effort window per phase segment*: only session decisions of the current rubric version give samples.
- `session-pool`: *Opening a session*, *Session decision*, *Main sessions for changes*: the brief is taken, stored, kept on replace and sent at launch; the change main session is opened with its change's brief.

## Impact

- Code: `packages/contracts` (decider port types, fake), `packages/decider` (brief builder), `packages/decider-system-one` (wire, request, rubric, records, store, tuning window filter), `packages/session-pool` (open, store, reopen/replace, launch request), `apps/web` composition (`main-session-request.ts`).
- Data: two additive migrations: `sessions.brief` (nullable JSON text) in module `sessions`; `decider_decisions.rubric_version` and `brief_chars` (nullable) in module `deciders`.
- External: System One decider entries receive the new state and criteria; no change to the transport or answer shape.
- Measurement: the creation-vs-first-milestone gap of #148 has no data until #181; compare per rubric version.
- Follow-ups: #180, #181, #182, #183, #184; openers in #43 and #39.
