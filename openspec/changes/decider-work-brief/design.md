## Context

The launch decision is made in `session-pool` (`server/launch-decision.ts`) from the `SessionRecord` after `open`, inside the scheduler; it builds a `SessionDecisionRequest` and calls the decider list (`decider-system-one`), which renders it to the System One wire (`domain/wire.ts`: `state` plus `questions`). The request has no description of the work, and the wire's criteria repeat the option names. `context` is an untyped string that `sessionRequestFor`/`effortRequestFor` overwrite with `{targetMix, riskSignals}`, and `effort-triggers` (#160) is extending that encoder for the effort request. Only the change main session is opened in production (`apps/web/.../main-session-request.ts`); its context package reaches the agent as its first Input (`changes/src/server/start.ts`, `contextText`).

## Goals / Non-Goals

**Goals:**
- Send a bounded work brief and typed work facts with every launch decision request.
- Give `tier` and `effort` a shared instruction and anchored criteria, versioned, and record the version.
- Keep the brief builder reusable by the future re-decision request (#184) and by the future openers (#180, #43, #39).
- Keep tuning windows on one scale across a rubric change.

**Non-Goals:**
- Effort request content (#160 for triggers, #184 for the brief and history); the effort wire is unchanged.
- Need and risk questions, model choice by fit (#182, #183).
- Shaping and subagent openers (#180, #43, #39).

## Decisions

**D1. The brief is a rendered string, stored with the session.** `OpenSessionRequest` gains `brief?: string`; the pool stores it in a new nullable column `sessions.brief`, copies it to a successor session (replace, and reopen of a failed session), and puts it into the launch request. Alternatives: carrying it inside `Work` (mixes free text into the rules' typed input) or reading it from the subject at launch through a new port (needs a port per subject, two of which have no opener yet). Storing the rendered text also makes #184 trivial: the milestone path reads `rec.brief`. Trade-off: the brief is frozen at open; acceptable because a change's context can only be amended before Start, and the phase, which does move, is a typed fact, not part of the brief.

**D2. One pure builder per work kind in `@livespec/decider`.** `renderWorkBrief(source: WorkBriefSource): string` with a discriminated `WorkBriefSource` (`change-main`, `shaping`, `implementer`, `reviewer`, `verifier`, `scout`). It lives next to `workProfile` because both describe a work item for the decider, and `@livespec/decider` is already a dependency of `session-pool` and `apps/web` and stays pure. Sections per kind, highest priority first:

| Kind | Sections |
|---|---|
| change-main | name, summary, references, notes |
| shaping | title, sources (title and body each), related issues |
| implementer | title, description, acceptance, files, last failure (fix round ≥ 1) |
| reviewer | persona, diff size, summary |
| verifier | target, scope |
| scout | question, scope |

**D3. Bound: 4000 characters, kept in priority order.** When the rendered text exceeds the bound, sections are kept whole in priority order while they fit; the first one that does not fit is cut to the room left and the rest are dropped, and the cut is marked with a line `[truncated]`. The pool applies the same bound (`boundBrief`) to a brief it receives, since `OpenSessionRequest` is a module boundary. 4000 characters keeps the request around 1k tokens, small next to the candidate list.

**D4. Typed facts extend the existing `workProfile` wire block.** `SessionDecisionRequest` gains `brief?: string` and `facts?: WorkFacts` (`difficulty`, `files` (the first 50), `fixRound`, `persona`, `risky`, `priority`). The pool derives `facts` from `Work` and the session's priority. The wire puts them next to role, phase and needs in `state.workProfile`, and the brief as `state.brief` (`null` when absent). A typed field instead of the `context` string avoids the collision with #160.

**D5. The session wire drops `targetMix`; `context` is untouched.** `sessionWire` stops reading `targetMix` from the decoded context; it still sends `riskSignals`. The effort wire keeps `targetMix` (its content belongs to #160 and #184). The encoder stays as is, so #160 can extend it without conflict.

**D6. Rubric as data in the `decider-system-one` domain.** A `rubric.ts` module holds `RUBRIC_VERSION` (1) (its test pins a SHA-256 of the instruction and criteria per version, computed in the test since the domain may not import `node:crypto`, so an edit without a version bump fails), the shared instruction defining the three axes (tier = capability, effort = care, model = fit; judge in absolute terms), and one anchored criterion per tier and per effort option. `sessionWire` uses it for the `tier` and `effort` questions; the `model` question gets the shared instruction too (its criteria stay one per candidate). The anchors:

| Option | Anchor |
|---|---|
| tier `basic` | follows a clear pattern already in the repository; mechanical edits |
| tier `broad` | an ordinary feature or fix across a few modules, with precedent |
| tier `deep` | new design, coordination across many modules, or non-trivial algorithms or concurrency |
| tier `frontier` | no known solution path, large ambiguity, or correctness very hard to check |
| effort `low` | mechanical change with immediate feedback; mistakes are cheap |
| effort `medium` | routine work, checked by tests |
| effort `high` | mistakes are costly or slow to notice: data, security, public API, wide blast radius |
| effort `xhigh` | irreversible, or the work already failed before |

**D7. Records: rubric version and brief length.** `decider_decisions` gains nullable `rubric_version` and `brief_chars`; a session decision record stores the rubric version it was asked with and the brief length (0 without a brief). The brief text is never stored in the record (privacy, size; it is on the session).

**D8. Tuning reads only the current rubric version.** `tierSamples` and the effort window take a session decision, with its milestone decisions, only when its `rubricVersion` equals `RUBRIC_VERSION`; existing records (no version) count as version 0. The filter runs in the pure sample functions after the store's latest-N read: versions only increase, so current-version decisions are always the newest and filtering before or after the limit gives the same window; the store query stays as is. Alternative: keep mixing versions; rejected because a new rubric is a new scale and the position rule would mix two scales. Consequence: right after the upgrade the windows are empty and tuning waits for the minimum window, which is the existing behaviour for a fresh install.

## Risks / Trade-offs

- [Brief frozen at open] → phase and other moving facts are typed fields read at launch; a re-decision (#184) can rebuild the brief from the subject if needed.
- [Tuning pause after upgrade] → existing minimum-window rule already handles it; the overview shows the window filling.
- [Anchors are prose an entry may ignore] → validated only by recorded scores; #148 overview per rubric version shows the effect; anchors can be revised with a version bump.
- [Larger request to System One] → bounded at 4000 characters; well under the transport's body cap, which applies to the answer only.
- [Brief text may contain user content] → it goes only to configured decider entries, as the context package already goes to the agent; it is not logged and not stored in decision records.

## Migration Plan

Two additive migrations, no backfill: module `sessions` adds `sessions.brief` (text, nullable); module `deciders` adds `decider_decisions.rubric_version` (integer, nullable) and `brief_chars` (integer, nullable). Rollback: older code ignores the columns. Sessions opened before the upgrade launch without a brief.

## Open Questions

None.
