## 1. Candidate facts in the contract and the pool

Blocked by: none

- [x] 1.1 `packages/contracts/src/ports/decider/port.ts`: add `scoresSource?: "user" | "decider"` and `efforts?: readonly Effort[]` to `ModelCandidate` (design D2); typecheck the workspace, no caller change needed.
- [x] 1.2 `packages/model-pools/src/server/pools/candidates.ts`: `toCandidate` maps `scoresSource` when the model has one; test "Score source is listed" in `packages/model-pools/src/server/model-pools.test.ts` (user, decider, none), failing first.
- [x] 1.3 `packages/session-pool/src/server/launch-decision.ts` › `request`: keep each candidate's `efforts` instead of stripping them; offered efforts unchanged; test "Each candidate carries its own efforts" in `packages/session-pool/src/server/launch.test.ts`, failing first.

## 2. Rubric version 2

Blocked by: none

- [ ] 2.1 `packages/decider-system-one/src/domain/rubric.test.ts`: failing tests for version 2, the `tags` meanings (14 capability tags and 4 operating traits, `data` = schemas, migrations and data transformation), the three mode policies worded as the delta spec table, the model instruction (question, inspect `work`/`facts`/`workProfile`/`candidates`/`tags`, focus naming `workProfile.needs`, `work`, `tags`, comparison within each tier, `implementerModel` and `reviewerIndependence` as context), unchanged tier and effort anchors, and a version 2 fingerprint entry next to the kept version 1 entry.
- [ ] 2.2 `packages/decider-system-one/src/domain/rubric.ts`: `RUBRIC_VERSION = 2`; add `modelInstruction`, `modePolicies: Record<ProjectMode, string>` and `tags: Record<Scored, string>` (meanings from `docs/design/workbench/20-agents.md`, traits per design D1); pin the new fingerprint.
- [ ] 2.3 Update tests that pin rubric version 1 as the current version to use `RUBRIC_VERSION` (grep `rubricVersion: 1` / `RUBRIC_VERSION` in `packages/decider-system-one/src`); keep explicit version 1 values where they are examples.

## 3. Session wire: candidate facts, tag meanings, model question

Blocked by: 1, 2

- [ ] 3.1 `packages/decider-system-one/src/domain/wire.test.ts`: failing tests for "Candidate facts are sent" (fit 0.7, source `user`, efforts `low`/`high`/`xhigh`), "Unknown facts are sent as null", "Fit does not reorder the candidates", "Tag meanings are sent", "Candidates pass through unchanged" (updated), "Three questions are asked" (no other question), "Model question is structured", "Policy follows the mode", "Option describes the candidate" (strongest `data`, `backend`, `testing`) and "Unknown cost".
- [ ] 3.2 New `domain/candidate-facts.ts` (candidate state, strongest tags) and `domain/model-question.ts` (the `model` question); `packages/decider-system-one/src/domain/wire.ts`: candidate state adds `scoresSource`, `fit` (from `@livespec/decider` `fit` on `r.needs`) and `efforts` (restricted and rank-ordered); `sessionWire` adds `state.tags`; the `model` question uses the rubric instruction plus `policy` of `r.mode` and option descriptions `{ tier, costPerMTokens, fit, strongest }`; split helpers to keep functions small.
- [ ] 3.3 New `packages/decider-system-one/src/server/system-one-session.test.ts` over a real System One client with a body-recording transport (kit gains a `port` option): "Migration brief reaches the entry with the data scores": two `broad` candidates, A `data` 0.3 and B `data` 0.9, a migration brief, scripted answer with B most probable; assert the sent state and that B is chosen.
- [ ] 3.4 Run `bun run check` and fix any failure.
