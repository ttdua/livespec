## Context

The launch decision is made in `session-pool` (`server/launch-decision.ts`) from the `SessionRecord` after `open`, inside the scheduler; it builds a `SessionDecisionRequest` and calls the decider list (`decider-system-one`), which renders it to the System One wire (`domain/wire.ts`: `state` plus `questions`). The request has no description of the work, and the wire asks `tier` and `effort` as Choice questions whose criteria repeat the option names. `context` is an untyped string that `sessionRequestFor`/`effortRequestFor` overwrite with `{targetMix, riskSignals}`, and `effort-triggers` (#160) is extending that encoder for the effort request. Only the change main session is opened in production (`apps/web/.../main-session-request.ts`); its context package reaches the agent as its first Input (`changes/src/server/start.ts`, `contextText`).

## Goals / Non-Goals

**Goals:**
- Send a bounded work brief and typed work facts with every launch decision request.
- Ask `tier` and `effort` as System One Score questions with structured instructions and anchored level objects, versioned, and record the version.
- Keep the brief builder reusable by the future re-decision request (#184) and by the future openers (#180, #43, #39).
- Keep tuning windows on one scale across a rubric change.

**Non-Goals:**
- Effort request content (#160 for triggers, #184 for the brief and history); the effort wire is unchanged.
- Need and risk questions, model choice by fit, and splitting tier and effort into atomic questions combined in code (#182, #183).
- Shaping and subagent openers (#180, #43, #39).

## Decisions

**D1. The brief is a structured object, stored with the session.** `OpenSessionRequest` gains `brief?: WorkBrief`; the pool stores it as JSON in a new nullable column `sessions.brief`, copies it to a successor session (replace, and reopen of a failed session), and puts it into the launch request. System One reads named JSON fields best and its questions can point at them by path (`` `work.summary` ``), so the brief is data, not markdown. Alternatives: carrying it inside `Work` (mixes free text into the rules' typed input) or reading it from the subject at launch through a new port (needs a port per subject, two of which have no opener yet). Storing it also makes #184 trivial: the milestone path reads `rec.brief`. Trade-off: the brief is frozen at open; acceptable because a change's context can only be amended before Start, and the phase, which does move, is a typed fact.

**D2. One pure builder per work kind in `@livespec/decider`.** `workBrief(source: WorkBriefSource): WorkBrief` with a discriminated `WorkBriefSource` (`change-main`, `shaping`, `implementer`, `reviewer`, `verifier`, `scout`); `WorkBrief` is the same shape with every text bounded, empty fields left out, and `truncated: true` when anything was cut. It lives next to `workProfile` because both describe a work item for the decider, and `@livespec/decider` is already a dependency of `session-pool` and `apps/web` and stays pure. Fields per kind:

| Kind | Fields |
|---|---|
| change-main | `name`, `summary`, `references[]`, `notes[]` |
| shaping | `title`, `sources[]` (`title`, `body`), `related[]` |
| implementer | `title`, `description`, `lastFailure` (fix round ≥ 1 only), `acceptance[]`, `files[]` |
| reviewer | `persona`, `diff` (`files`: small ≤ 5, medium ≤ 20, else large; `lines`: small ≤ 100, medium ≤ 500, else large), `summary` |
| verifier | `target`, `scope` |
| scout | `question`, `scope` |

**D3. Bounds per field and in total.** Long text fields (`summary`, `description`, `body`, `lastFailure`, `question`) are cut to 2000 characters, short ones (`name`, `title`, a source title, each string list item) to 300, lists to their first 20 items; then, while the JSON of the brief, counted with the `truncated` mark it will carry, is above 4000 characters, the lowest-priority field (the last in the table row) is dropped. An implementer's `files` (20 in the brief) and `facts.files` (50) overlap on purpose: the brief is what the work is about, the facts what it touches. A cut text ends with `…`, and the brief carries `truncated: true`. The pool re-applies the bounds (`boundWorkBrief`) to a brief it receives, since `OpenSessionRequest` is a module boundary. Jev's limit is 32k tokens per question, so the bound is about keeping the state free of distractors, not about fitting.

**D4. Typed facts next to the brief, numbers as words.** `SessionDecisionRequest` gains `brief?: WorkBrief` and `facts?: WorkFacts` (`difficulty`, `files` (the first 50), `fixRound`, `persona`, `risky`, `priority`). The pool derives `facts` from `Work` and the session's priority. The wire sends `state.work` (the brief, `null` when absent) and `state.facts`, next to `state.workProfile` (role, phase, needs). System One judges words better than numbers, so the wire sends `facts.fixRound` as words (`first attempt`, `retry after one failure`, `retry after several failures`). The top-level `attempt` stays as it is: it counts launch attempts of the decision (always 1 today), not fix rounds, and fix-loop #43 fills it. A typed field instead of the `context` string avoids the collision with #160.

**D5. The session wire drops `targetMix`; `context` is untouched.** `sessionWire` stops reading `targetMix` from the decoded context; it still sends `riskSignals`. The effort wire keeps `targetMix` (its content belongs to #160 and #184). The encoder stays as is, so #160 can extend it without conflict.

**D6. Tier and effort as Score questions under a versioned rubric.** System One's Score question rates a state against ordered levels and returns a probability per level; Choice has no order and leans toward its first option. `tier` and `effort` become Score questions; `model` stays a Choice until #182. A `rubric.ts` module in the `decider-system-one` domain holds `RUBRIC_VERSION` (1) and, as data:
- one structured instruction per question: `{ question, inspect: ["`work`", "`facts`", "`workProfile`"], focus }`, where `focus` says to judge in absolute terms, not against any distribution, and states the axis (tier: the capability the work needs; effort: the care each step needs);
- one level object per tier and per offerable effort, `{ what, not_for, examples }`, the same fields on every level, describing situations rather than degrees.

The levels sent are the offered ones in rank order (`basic` → `frontier`; `low` → `xhigh` among the offered). Its test pins a SHA-256 of the instructions and levels per version (computed in the test, since the domain may not import `node:crypto`), so an edit without a version bump fails. The level anchors (`what`):

| Level | `what` |
|---|---|
| tier `basic` | follows a clear pattern already in the repository; mechanical edits |
| tier `broad` | an ordinary feature or fix across a few modules, with precedent |
| tier `deep` | new design, coordination across many modules, or non-trivial algorithms or concurrency |
| tier `frontier` | no known solution path, large ambiguity, or correctness very hard to check |
| effort `low` | mechanical change with immediate feedback; mistakes are cheap |
| effort `medium` | routine work, checked by tests |
| effort `high` | mistakes are costly or slow to notice: data, security, public API, wide blast radius |
| effort `xhigh` | irreversible, or the work already failed before |

**D7. Reading a Score answer back.** The answer of a Score question carries `probabilities` keyed by level index (`"0"`, `"1"`, …) and a `score`. The wire maps each index back to the offered tier or effort at that position and returns `tierProbabilities` / `effortProbabilities` as today; the answered tier and effort are the level with the highest probability (the first on a tie). The API's `score` is not used: offered efforts can skip a rank (for example `low`, `high`, `xhigh`), so a level index is not the effort rank; the existing tier and effort scores (`Σ rank × P̂`) keep their definition, so cut points and tuning are unchanged. A Score answer must carry probabilities; one whose probabilities do not name exactly the sent level indices, or are outside [0,1], is invalid. An absent `tier` answer is still accepted (an answer without a tier, as today). A question with a single offered level is not sent (a one-level Score is meaningless): the wire fills that level with probability 1. With no offered level the answer fails validation as today and the next entry is asked. `DeciderPort` and its validation are unchanged.

**D8. Records: rubric version and brief size.** `decider_decisions` gains nullable `rubric_version` and `brief_chars`; a session decision record stores the rubric version it was asked with and the length of the brief's JSON (0 without a brief). The brief text is never stored in the record (privacy, size; it is on the session).

**D9. Tuning reads only the current rubric version.** `tierSamples` and the effort window take a session decision, with its milestone decisions, only when its `rubricVersion` equals `RUBRIC_VERSION`; existing records (no version) count as version 0. The filter runs in the pure sample functions after the store's latest-N read: versions only increase, so current-version decisions are always the newest and filtering before or after the limit gives the same window; the store query stays as is. Alternative: keep mixing versions; rejected because a new rubric is a new scale and the position rule would mix two scales. Consequence: right after the upgrade the windows are empty and tuning waits for the minimum window, which is the existing behaviour for a fresh install.

## Risks / Trade-offs

- [Brief frozen at open] → phase and other moving facts are typed fields read at launch; a re-decision (#184) can rebuild the brief from the subject if needed.
- [Tuning pause after upgrade] → existing minimum-window rule already handles it; the overview shows the window filling.
- [Anchors may be read literally or ignored] → validated only by recorded scores; #148 overview per rubric version shows the effect; anchors can be revised with a version bump.
- [Larger request to System One] → the brief is bounded at 4000 characters of JSON; far under Jev's 32k tokens per question.
- [Other System One compatible entries may not support Score] → TypeSafe Jev, CrossModel and LiteLLM's `/v1/systemone` accept `score`; an entry that rejects it fails as `unavailable` or `invalid-answer`, the next entry is asked and the rules decide last, as today.
- [Brief text may contain user content] → it goes only to configured decider entries, as the context package already goes to the agent; it is not logged and not stored in decision records.

## Migration Plan

Two additive migrations, no backfill: module `sessions` adds `sessions.brief` (JSON text, nullable); module `deciders` adds `decider_decisions.rubric_version` (integer, nullable) and `brief_chars` (integer, nullable). Rollback: older code ignores the columns. Sessions opened before the upgrade launch without a brief.

## Open Questions

None.
