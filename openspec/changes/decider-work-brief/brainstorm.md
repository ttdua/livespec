## Design Summary

**Intent.** The decider must decide tier, model and effort on the work itself, so a launch decision tells work items apart. Today the session request carries the role, phase, tag needs and candidates but no description of the work, and its questions name options with no meaning (`"tier: basic"`). Every change main session in the same phase sends almost the same state, so no cut point can separate them (the `decider-tuning` #148 position rule recalibrates scale, not order).

**What the owner sees.** A session launched for a copy fix and one launched for a data migration get different tier and effort scores, because the decider reads what each one is about and answers against fixed anchors.

**Three decisions, three business questions.** The request defines them so they stay independent:

| Decision | Question | Driven by | Not driven by |
|---|---|---|---|
| Tier | How much **capability** does the work need: reasoning depth, novelty, ambiguity, breadth? | difficulty, ambiguity, new design vs known pattern, number of areas | risk, retries |
| Effort | How much **care** per step: thinking and checking budget? | risk, irreversibility, blast radius, whether results are checked at once, fix round | knowledge depth |
| Model | Which candidate inside the tier **fits** the needed capabilities? | needs, capability scores, cost, reviewer independence | difficulty |

A hard but low-risk task (exploring an architecture) can be `deep` with `medium` effort; an easy but irreversible one (a data migration) `broad` with `high`.

**When the decider is called.** At launch, once per session, for every role (`decideSession`: tier, model, effort; tier and model are then fixed for the session). During the session, only effort is re-decided, for main and Shaping sessions at milestones (and the triggers of #160). A replacement session or a new fix round is a new launch.

**What the launch request carries (this change).**

- **Work brief** (a structured JSON object in the request state, not prose or markdown, bounded per field and in total, built by one reusable function of the session's work so a re-decision can send it later; System One models read named JSON fields best and questions can point at them by path, such as `` `work.summary` ``):
  - change main session: name, summary, references, notes (the same context the agent receives as its first Input); the current phase is a structured fact;
  - Shaping session: title, sources (issue title and body), related issues;
  - subagent: implementer unit title, description, acceptance, files, planned difficulty, and for a fix round the last failure; reviewer persona and diff size; verifier and scout target and scope.
- **Structured facts** as typed fields, not prose: role, phase, difficulty, tags, files, fix round, attempt, models tried, priority, risky flag, risk signals. Numbers the decider would have to compare (fix round, attempt) are sent as words (`first attempt`, `retry after one failure`, `retry after several failures`), since System One models judge words better than numbers.
- **Candidates**: id, tier, capability scores, cost (for the model choice only).
- **Not sent any more**: the mode's target mix. The mix is the cut points' and tuning's job; showing it to the decider pulls its answer toward the mix and spoils scoring by content.

**How the questions are asked.** Tier and effort are ordered scales, so they are asked as System One **Score** questions (ordered levels, a probability per level), not as Choice questions: a Choice has no order and leans toward its first option. Each instruction is structured (the question, the state fields to inspect, the focus) and says to judge the work in absolute terms, not against any distribution. Each level is an object with the same fields (what it covers, what it is not for, examples), describing a situation rather than a degree. The levels are anchored (for example `basic`: follows a clear pattern already in the repository; `deep`: new design across modules or non-trivial algorithms or concurrency; effort `low`: mechanical change with immediate feedback; `xhigh`: irreversible, or failed several times). Anchors keep scores ordered the same way across sessions, which tuning relies on. The answer still comes back to the port as tier and effort probabilities, so the tier and effort scores, cut points and tuning keep their meaning. The rubric carries a version recorded with each decision, so tuning knows when the scale changed.

**Goals.** Launch scores separate work items by their content; the same rubric can serve re-decisions later; the brief is cheap to build and bounded.
**Non-goals (tracked elsewhere).** Splitting tier and effort into several atomic Score or Noul questions combined in code (novelty, breadth, ambiguity, irreversibility…), as System One guidance recommends: #182 and #183. Opening Shaping sessions (#180) and subagent sessions (`fix-loop` #43, scouts via `mcp-tools-shaping` #39); milestone wiring (#181); need questions and model choice by fit (#182); risk signals and risk questions (#183); the brief and history in effort re-decisions (#184); trigger contents (#160).
**Anti-goals.** A brief so long it dominates the decider's cost or latency; prose duplicating structured facts; the decider seeing the target mix or cut points.

**Existing requirements altered.**
- `decider-system-one` › *Request context*: the request also carries the work brief and the structured facts; it no longer carries the target mix; the `tier` and `effort` questions become Score questions with structured instructions and anchored level objects under a rubric version; the `model` question stays a Choice until #182 replaces it.
- `decider-system-one` › *Recorded decisions and events*: a session decision also records the rubric version and whether a brief was sent (its length), not the brief text.
- `session-pool` › *Opening a session* and *Launching a session*: opening takes an optional work brief; the launch request sends it; a replacement session keeps it.
- `domain-contracts`: `SessionDecisionRequest` gains the brief and facts (additive).

## Alternatives Considered

### Alternative A: Put the brief in the existing `context` string
- **Approach**: append the brief to the JSON `context` that already holds the target mix and risk signals.
- **Pros**: no contract change.
- **Cons**: `context` is rewritten by `sessionRequestFor`/`effortRequestFor`, and #160 is extending the same encoder for trigger contents; two changes would fight over one untyped string.
- **Why not chosen**: a typed field is clearer and avoids the collision.

### Alternative B: Brief only, keep the questions as they are
- **Approach**: send the brief, leave `tier`/`effort` criteria as bare option names and keep the target mix.
- **Pros**: smallest change.
- **Cons**: without anchors the decider has no shared scale, so the brief changes scores but not reliably their order; the target mix keeps pulling answers toward the mix.
- **Why not chosen**: the goal is a stable order by content; anchors are what give it.

### Alternative D: Markdown brief and Choice questions
- **Approach**: render the brief as markdown text and keep `tier` and `effort` as Choice questions with anchored criteria.
- **Pros**: closest to today's wire.
- **Cons**: System One models read named JSON fields best and point questions at them by path; a Choice ignores the order of tiers and efforts and leans toward its first option.
- **Why not chosen**: the owner chose the structured state and Score questions after reviewing the System One request model.

### Alternative C: Full redesign in one change (brief, needs, risk, re-decision)
- **Approach**: also add need and risk questions, model choice by fit, and the brief in effort requests.
- **Pros**: one consistent step.
- **Cons**: changes model choice rules and effort floors at once, depends on #160, and is hard to measure: no way to tell which part moved the scores.
- **Why not chosen**: split into #182, #183, #184 so each effect can be measured.

## Agreed Approach

Alternative B extended with anchors (owner-approved): a typed work brief and structured facts in the launch request, a shared instruction with anchored criteria for `tier` and `effort` and a rubric version, the target mix removed from the request. The brief builder is a reusable function of the session's work. Only the change main session has an opener today, so only it is filled in production by this change; the brief content for Shaping and subagent sessions is specified so their openers (#180, #43, #39) fill it.

## Key Decisions

1. Tier = capability, effort = care, model = fit; the request states this (owner).
2. The brief is a typed field, not part of `context` (owner, to stay clear of #160), and a JSON object, not markdown (owner, after reviewing the System One request model).
3. `tier` and `effort` are Score questions with anchored level objects and a recorded rubric version (owner). Atomic sub-questions are left to #182 and #183 (owner).
4. The target mix is no longer sent to the decider (owner).
5. Scope limited to the launch request; follow-ups tracked as #180–#184 and comments on #43 and #39 (owner).
6. The change main brief is the same content as its first Input: name, summary, references, notes; the phase goes in the structured facts (my call, accepted).
7. The brief is not stored in the decision record; its length and the rubric version are (my call).
8. Bounded size per field and in total, truncation marked in the object (my call; the bounds are a design decision).

## Open Questions

- None for the owner. Measurement note: the creation-vs-first-milestone gap of #148 has no data until #181 wires milestones, and is partly confounded once #160 and #184 land; compare per rubric version.
