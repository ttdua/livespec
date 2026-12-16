## Context

A session launch builds a `SessionDecisionRequest` in `session-pool` (`server/launch-decision.ts`) from the eligible candidates of `model-pools` (`server/pools/candidates.ts`), and `decider-system-one` renders it to the System One wire (`domain/wire.ts` › `sessionWire`, `scoreQuestions`). `tier` and `effort` are Score questions with structured instructions and anchored levels from `domain/rubric.ts` (version 1, fingerprint pinned by `rubric.test.ts`). `model` is a Choice with a one-line instruction and criteria `model: <id>`; its probabilities are read back aligned with the candidates and `domain/session-choice.ts` takes the highest one inside the used tier.

What the decider sees per candidate today: `id`, `tier`, `scores`, `costPerMTokens`. The launch computes each candidate's own efforts (`withEfforts`) and then strips them (`candidates.map(({ efforts: _efforts, ...c }) => c)`); the pool knows `scoresSource` (`user` or `decider`) but does not list it. Tag meanings exist only in `docs/design/workbench/20-agents.md`.

System One accepts `instructions` and Choice option descriptions as a string, an object, an array or `null`; field names are free and seen by the model (docs.typesafe.ai › Primitives › Advanced: structure, Choice).

## Goals / Non-Goals

**Goals:**
- Every fact the model choice depends on reaches the decider: tag meanings, each candidate's fit, score source and own efforts.
- The `model` question states the selection criteria of the workbench design, under the versioned rubric.

**Non-Goals:**
- Any change to how the answer is read or to the model inside the tier (`session-choice.ts` unchanged).
- Any change to `@livespec/decider` rules, the record or the store schema.

## Decisions

**D1. Tag meanings live in the rubric.** `SESSION_RUBRIC` gains `tags: Record<Scored, string>`, one meaning per capability tag and operating trait, taken from the capability-tag table of `20-agents.md`; the four traits get meanings in the same style (`long-context`: keeps track of large inputs and long sessions; `tool-reliability`: calls tools correctly and recovers from tool errors; `instruction-following`: does what was asked, within the stated scope; `speed`: answers quickly). They are sent once as `state.tags`. Being part of the rubric, an edit changes the fingerprint and needs a version bump. Alternative: a constant in `@livespec/contracts` beside `CAPABILITY_TAGS`. Rejected: no other module needs the texts today, and outside the rubric an edit would change what the decider sees without a version.

**D2. Candidate facts.** `ModelCandidate` (contracts) gains `scoresSource?: "user" | "decider"` and `efforts?: readonly Effort[]`, both optional so existing callers and fakes stay valid; `RuleCandidate` keeps its shape (it already adds `efforts`). `model-pools` sets `scoresSource` from the worker model; `session-pool` stops stripping `efforts`. The wire's candidate state becomes:

```json
{ "id": "pi/sonnet", "tier": "broad", "costPerMTokens": 6,
  "scores": { "data": 0.8 }, "scoresSource": "user", "fit": 0.74,
  "efforts": ["low", "medium", "high", "xhigh"] }
```

- `fit` is `fit(c.scores, r.needs)` from `@livespec/decider` (the domain may import it); it is a fact, not a filter or a rank, so *Valid answer is final* and "No rule SHALL narrow, rank or replace the model inside the tier" hold.
- `scoresSource` is `null` and `efforts` is `null` when the candidate has none; `costPerMTokens` keeps today's shape in the state (absent when unknown); the option description sends it as `null`.
- `efforts` are restricted to `low`, `medium`, `high` and `xhigh`, in rank order, like the offered efforts (`max` is never offered to a decider).
- Candidates keep their given order (*Candidates pass through unchanged*).

**D3. The model question.** Still a Choice, so the answer and `modelProbabilities` are read as today. Its instruction is a rubric `Instruction` with one more field:

```json
{ "question": "Which candidate fits this work best?",
  "inspect": ["`work`", "`facts`", "`workProfile`", "`candidates`", "`tags`"],
  "focus": "Match the capabilities the work needs, from `workProfile.needs` and what `work` implies, against each candidate's scores, by the meaning of each tag in `tags`. `fit` is the weighted share of the profile's needs a candidate covers. Only the candidates of the tier the work gets are compared, so rank candidates within each tier. `implementerModel` and `reviewerIndependence` are context, not a rule.",
  "policy": "<the policy of the request's mode>" }
```

The rubric holds one policy per project mode, from the mode table of `20-agents.md`, worded exactly as the delta spec's "Policy follows the mode" table; the wire sends the one of `r.mode`. "Covers the work's needs" is left to the decider's judgement rather than pinned to the rules threshold 0.6: the threshold is a rules device, and the decider also reads needs the profile lacks.

Each option key stays the candidate id; its description becomes an object `{ tier, costPerMTokens, fit, strongest }`, where `strongest` lists the candidate's three highest-scored capability tags (highest score first, tag order on a tie, only scores above 0). Alternative: keep `model: <id>` descriptions and rely on `state.candidates`. Rejected: the Choice docs advise descriptions that separate the options, and the summary costs a few tokens.

**D4. Rubric version 3.** Rebase note (2026-12-16): `decider-risk-signals` (#223) merged first and took rubric version 2 for the risk questions, so this change ships as version 3; the fingerprints of versions 1 and 2 stay pinned. `RUBRIC_VERSION` becomes 3 (planned as 2); `SessionRubric` gains `modelInstruction` (`Instruction & { policy }` is built in the wire from `modePolicies`), `modePolicies: Record<ProjectMode, string>` and `tags`. The tier and effort instructions and levels are unchanged. `rubric.test.ts` adds the version 2 fingerprint and keeps the version 1 entry. Records store version 2; tuning reads only the current version (`tuning/samples.ts`), and nothing is released, so no version 1 record needs handling. Scenarios in unchanged specs that name version 1 as an example (`decider-tuning` › *Older rubric never enters*, `decider-tier-scoring` › *Rules decision keeps the rubric version*, `decider-system-one` › *Record keeps the rubric version and brief length*) stay valid as examples and are not modified; their tests use `RUBRIC_VERSION` or explicit values. The fingerprint is a SHA-256 of the whole `SESSION_RUBRIC` object, so tag meanings and mode policies are covered as they are part of it. The scenario name "Rubric version 1 anchors" is kept (archive matches it) and now covers version 2, which keeps the same anchors.

## Risks / Trade-offs

- [Choice leans toward its first option (noted in `decider-work-brief` D6)] → candidates keep the pool's order as the spec requires; the summary per option and `fit` give the decider a reason to move off the first. A tier-scoped or shuffled order is left for later if records show the bias.
- [The pick stays the decider's, so the migration acceptance case is not deterministic] → tests check that the request carries the facts (brief, tag meanings, `data` score, fit) and that a scripted answer preferring the higher-`data` in-tier candidate is chosen.
- [`fit` uses the rules profile, which is thin for the main session (`areas: []`)] → the focus tells the decider to read needs from `work` too, and `tags` gives the meanings to do it.
- [Larger request] → 18 short tag meanings and one summary per candidate; candidate count is bounded by the pool.

## Migration Plan

No schema change and no data migration. Rollback is a revert; records written under version 2 stay readable.

## Open Questions

None.
