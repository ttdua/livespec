# decider-rules Specification

## Purpose

Defines `@livespec/decider`'s rules fallback, the built-in last entry of every decider list, run only when no decider gives a valid answer:
- work profiles (tag needs with `core` and `useful` weights) for Shapings, change main sessions, scouts, implementers, reviewers and verifiers, and `fit` against model scores;
- a knowledge score per launch, turned into a model tier by per-mode cut points (pi-jev-pilot targets and seed), with `frontier` reached only by the cut;
- model choice by fit, cost and order, with reviewer and verifier independence from the implementer's model when the app setting `reviewerIndependence` is on;
- effort from the care the work needs, with a risk floor, an `xhigh` ceiling and a clamp to the model's efforts;
- build mode per unit, fix-loop steps and the round-four offer;
- the caller helper that keeps the rules from running when a decider answered.

## Requirements


### Requirement: Decider rules package
The workspace SHALL provide `@livespec/decider`. Its root entry SHALL export the rules as pure functions. Its source files other than tests MUST import only `@livespec/contracts` and relative modules. They MUST NOT call `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`. A repository guard test SHALL enforce both rules on the code with comments stripped.

#### Scenario: Rules stay pure
- **WHEN** the repository guard scans `packages/decider/src`
- **THEN** it reports no import other than `@livespec/contracts` and relative paths, and no impure call

#### Scenario: Guard catches an impure call
- **WHEN** the guard checks a source file of the package that contains `Date.now()`
- **THEN** it reports that file

### Requirement: Work profiles
The rules SHALL derive the tag needs of a work item as `TagNeed`s, each `core` (weight 1.0) or `useful` (weight 0.5), by its session kind. The fix round of an implementer is the unit's round number: 1 is the first build, and a retry starts at 2. A tag listed twice MUST keep its highest weight and its first position.

#### Scenario: Profile table

| Work | `core` | `useful` |
|---|---|---|
| Shaping | `investigation`, `specification`, `verification`, `writing` | `long-context`, plus the tags of its sources |
| change main session | `specification`, `planning`, `writing`, `investigation`, plus the brief's implementation areas | `long-context`, plus `ui-design` for a UI change |
| scout | `investigation` | `speed` |
| implementer | the unit's tags, the tags inferred from its files, `testing`, plus `debugging` when the fix round is at least 2 | none |
| reviewer | `code-review`, plus `security-review` for the security persona and `ui-design` for the UI persona; the performance persona adds none | none |
| verifier | `verification` | none |

- **WHEN** the needs of each kind of work are derived
- **THEN** they hold the tags of its row with the weights of their column, `core` first

#### Scenario: Implementer profile from the unit
- **WHEN** an implementer works on a unit tagged `backend`, with files `src/app.svelte` and `db/migrations/001.sql`, on its first attempt
- **THEN** its needs are `backend`, `frontend`, `data` and `testing`, all `core`, in that order

#### Scenario: Retry adds debugging
- **WHEN** the same implementer runs fix round 2
- **THEN** its needs also include `debugging` as `core`

#### Scenario: Main session of a UI change
- **WHEN** a main session's brief lists the area `frontend` and marks the change as UI
- **THEN** its needs are `specification`, `planning`, `writing`, `investigation` and `frontend` as `core`, and `long-context` and `ui-design` as `useful`

#### Scenario: Security reviewer
- **WHEN** a reviewer has the persona `security`
- **THEN** its needs are `code-review` and `security-review`, both `core`

#### Scenario: UI reviewer
- **WHEN** a reviewer has the persona `ui`
- **THEN** its needs are `code-review` and `ui-design`, both `core`

#### Scenario: Duplicate tag keeps the highest weight
- **WHEN** a Shaping's sources add the tag `investigation`
- **THEN** its needs hold `investigation` once, as `core`, in its first position

#### Scenario: Performance reviewer
- **WHEN** a reviewer has the persona `performance`
- **THEN** its needs are `code-review` only, as `core`

### Requirement: Unit tags inferred from files
The rules SHALL add implementation tags from a unit's file paths:
- `frontend` for files ending `.svelte`, `.css`, `.scss`, `.tsx`, `.jsx` or `.html`;
- `data` for files ending `.sql` or with a path segment `migrations`;
- `infrastructure` for a file named `Dockerfile`, a path under `.github/workflows/`, or a file ending `.sh`.

Other files MUST add no tag.

#### Scenario: Inference table

| File | Tag |
|---|---|
| `web/Button.tsx` | `frontend` |
| `styles/app.scss` | `frontend` |
| `schema.sql` | `data` |
| `db/migrations/002_add.ts` | `data` |
| `Dockerfile` | `infrastructure` |
| `.github/workflows/ci.yml` | `infrastructure` |
| `scripts/release.sh` | `infrastructure` |
| `src/domain/order.ts` | none |

- **WHEN** each file is inferred
- **THEN** it adds the tag in its row

### Requirement: Fit
The fit of a model for a profile SHALL be `Σ weight(tag) × score(model, tag) / Σ weight(tag)`, rounded to 3 decimals. A missing score MUST count as 0, and an empty profile MUST have fit 0. The fit threshold SHALL be 0.6.

#### Scenario: Weighted fit
- **WHEN** a profile needs `backend` as `core` and `speed` as `useful`, and a model scores `backend` 0.9 and `speed` 0.3
- **THEN** its fit is 0.7

#### Scenario: Missing score counts as zero
- **WHEN** a profile needs `backend` and `frontend` as `core`, and a model scores only `backend` 0.8
- **THEN** its fit is 0.4

#### Scenario: Fit is rounded to 3 decimals
- **WHEN** a profile needs `backend`, `frontend` and `data` as `core`, and a model scores only `backend` 1
- **THEN** its fit is 0.333

#### Scenario: Empty profile
- **WHEN** a profile has no needs
- **THEN** every model's fit is 0

### Requirement: Knowledge score
The rules SHALL give each launch a knowledge score from its work:

| Work | Score |
|---|---|
| scout, verifier | 0.5 |
| implementer, difficulty low | 0.8 |
| implementer, difficulty medium; reviewer | 1.3 |
| implementer, difficulty high; main session; Shaping | 1.8 |

0.2 SHALL be added when the core needs include `security-review` or `data`. The score MUST NOT depend on risk, effort, attempts or the fix round.

#### Scenario: Scores by work
- **WHEN** knowledge scores are computed for a scout, a low unit, a medium unit, a reviewer, a high unit and a main session
- **THEN** they are 0.5, 0.8, 1.3, 1.3, 1.8 and 1.8

#### Scenario: Specialist depth
- **WHEN** a high-difficulty unit is tagged `data`
- **THEN** its knowledge score is 2.0

#### Scenario: Security reviewer depth
- **WHEN** a reviewer has the persona `security`
- **THEN** its knowledge score is 1.5

#### Scenario: Risk and retries do not move the score
- **WHEN** a medium unit is marked risky and runs fix round 2
- **THEN** its knowledge score is still 1.3

### Requirement: Cut points
The rules SHALL compute cut points `basicMax`, `broadMax` and `frontierMin` for the project mode from the last 200 given knowledge scores, following pi-jev-pilot ADR 0008/0010. The mode targets SHALL be, in percent `basic`/`broad`/`deep` with a frontier cap: `budget` 50/40/10, cap 0; `standard` 20/53/26, cap 1; `premium` 0/50/47, cap 3. With fewer than 100 scores, the seed MUST apply: `budget` 1.36 / 1.868 / none; `standard` 1.045 / 1.636 / 2.055; `premium` none / 1.36 / 1.984.

#### Scenario: Seed below 100 scores
- **WHEN** 99 scores are given and the mode is `standard`
- **THEN** the cut points are 1.045, 1.636 and 2.055, reported as `seed`

### Requirement: Cut point computation
For `n` sorted window scores, a cut at a cumulative target share of `p` percent SHALL be the score at the 1-based position `floor((p × n + 50) / 100)`, clamped to 1…n (`basicMax` is unreachable when the `basic` share is 0). `frontierMin` SHALL be the lowest distinct score above `broadMax` with at most `floor(cap × n / 100)` scores at or above it, and MUST be unreachable when that limit is 0 or no such score exists.

#### Scenario: Positions in a window of 200
- **WHEN** the cut points of 200 scores are computed in `standard` mode
- **THEN** `basicMax` is the 40th lowest score and `broadMax` the 146th lowest

### Requirement: Tier of a knowledge score
A score SHALL map to:
- `frontier` when it is at or above `frontierMin`;
- otherwise `basic` at or below `basicMax`;
- otherwise `broad` at or below `broadMax`;
- otherwise `deep`.

When the project's frontier switch is off, `frontierMin` MUST be unreachable.

#### Scenario: Seed in standard mode
- **WHEN** fewer than 100 scores are given and the mode is `standard`
- **THEN** a score of 0.8 maps to `basic`, 1.3 to `broad` and 1.8 to `deep`, and the cut points are reported as `seed`

#### Scenario: Seed in budget and premium modes
- **WHEN** fewer than 100 scores are given and the frontier switch is on
- **THEN** in `budget` 1.3 maps to `basic` and 2.0 to `deep`; in `premium` 0.5 maps to `broad` and 2.0 to `frontier`

#### Scenario: Frontier switch off
- **WHEN** the mode is `premium`, the switch is off and the score is 2.5
- **THEN** the tier is `deep`

#### Scenario: Window cut points send ties to the lower tier
- **WHEN** 200 scores are given, 100 of 1.0, 60 of 1.5 and 40 of 2.0, and the mode is `standard`
- **THEN** the cut points are reported as `window`, 1.0 maps to `basic`, 1.5 to `broad` and 2.0 to `deep`

#### Scenario: Window frontier cap
- **WHEN** 200 scores are given, 100 of 1.0, 94 of 1.5 and 6 of 2.5, the mode is `premium` and the frontier switch is on
- **THEN** 2.5 maps to `frontier`, 1.5 to `deep` and 1.0 to `broad`

#### Scenario: Only the latest 200 scores count
- **WHEN** 300 scores are given in `standard` mode, first 100 of 0.1, then 100 of 1.0, 60 of 1.5 and 40 of 2.0
- **THEN** the cut points equal those of the last 200 scores alone: 1.0 maps to `basic`, 1.5 to `broad` and 2.0 to `deep`

### Requirement: Reviewer avoids the implementer's model
The session rules input SHALL carry `reviewerIndependence`, the app setting of that name. For a reviewer or verifier with `reviewerIndependence` on, the rules MUST remove the model that implemented the work from the candidates, free and busy, when another candidate is in a tier that "Used tier" can use, and keep it otherwise. With `reviewerIndependence` off, the rules MUST NOT remove it: the implementer's model is an ordinary candidate, chosen by fit, tier and cost as for every other role. Every other role ignores the setting.

#### Scenario: Reviewer avoids the implementer's model
- **WHEN** `reviewerIndependence` is on, a reviewer's best candidate is the model that implemented the work and another usable candidate of the same tier exists
- **THEN** the other candidate is chosen

#### Scenario: Verifier avoids the implementer's model even below the threshold
- **WHEN** `reviewerIndependence` is on and a verifier's candidates in its cut tier are the implementer's model with fit 0.9 and another model with fit 0.4
- **THEN** the other model is chosen with rule `below-threshold`

#### Scenario: Reviewer keeps the only model
- **WHEN** `reviewerIndependence` is on and the implementer's model is the reviewer's only candidate
- **THEN** it is chosen

#### Scenario: Reviewer may use the implementer's model when independence is off
- **WHEN** `reviewerIndependence` is off, a reviewer's best candidate is the model that implemented the work and another usable candidate of the same tier exists
- **THEN** the implementer's model is chosen

#### Scenario: Verifier may use the implementer's model when independence is off
- **WHEN** `reviewerIndependence` is off and a verifier's candidates in its cut tier are the implementer's model with fit 0.9 and another model with fit 0.4
- **THEN** the implementer's model is chosen with rule `cut`

#### Scenario: Other roles ignore the setting
- **WHEN** `reviewerIndependence` is on and an implementer session is decided with the same candidates and the same work as with it off
- **THEN** both decisions choose the same model

#### Scenario: No candidate
- **WHEN** the candidate list is empty
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Reviewer moves to another tier rather than use the implementer's model
- **WHEN** `reviewerIndependence` is on, `emptyTier` is `up`, the cut gives `broad`, the only `broad` candidate is the implementer's model and a `deep` one exists
- **THEN** the `deep` candidate is chosen with rule `tier-up`

#### Scenario: Implementer's model is kept when only frontier remains
- **WHEN** `reviewerIndependence` is on, the cut gives `broad`, and the candidates are the implementer's `broad` model with fit 0.8 and a `frontier` one
- **THEN** the implementer's model is chosen with rule `cut`

#### Scenario: Busy other model is waited for
- **WHEN** `reviewerIndependence` is on, the cut gives `broad`, the implementer's `broad` model is free and the only other `broad` model is busy
- **THEN** the result is an error with code `no-candidate`

### Requirement: Frontier only by the cut
A `frontier` candidate SHALL be chosen only when the cut gives `frontier` (or in fix round 4); every tier move, in either direction, MUST skip `frontier`.

#### Scenario: Frontier is not a move target
- **WHEN** `emptyTier` is `up`, the cut gives `deep`, and the only candidates are one `frontier` model with fit 0.9 and one `broad` model with fit 0.4
- **THEN** the `broad` candidate is chosen with rule `tier-down`

### Requirement: Peer ranking
Among candidates of one tier, the rules SHALL rank by fit descending, then by cost per million tokens ascending with a missing cost last, then by the given candidate order.

#### Scenario: Cheaper peer on equal fit
- **WHEN** two `broad` candidates have fit 0.8, one costing 6 and one costing 3 per million tokens
- **THEN** the one costing 3 is chosen

#### Scenario: Given order breaks a full tie
- **WHEN** two `broad` candidates have fit 0.8 and no cost
- **THEN** the first one given is chosen

### Requirement: Effort by rules
The rules SHALL derive effort from the care the work needs, not from the model or the mode:

| Work | Effort |
|---|---|
| scout, reviewer, verifier | `high` |
| Shaping | `xhigh` |
| main session in `specify` or `plan` | `xhigh` |
| main session in `build`, `review` or `ship` | `high` |
| implementer, difficulty low / medium / high | `medium` / `high` / `xhigh` |
| implementer, fix round at least 2 | `xhigh` |

#### Scenario: Scout works with care
- **WHEN** the rules decide a scout launch on a model offering every effort
- **THEN** the effort is `high` with rule `work`

#### Scenario: Efforts by work
- **WHEN** the rules decide a low unit, a medium unit, a high unit, a main session in `plan` and a main session in `ship`
- **THEN** the efforts are `medium`, `high`, `xhigh`, `xhigh` and `high`

#### Scenario: First build is not a retry
- **WHEN** the rules decide a medium unit at fix round 1 and at fix round 2
- **THEN** the efforts are `high` and `xhigh`

### Requirement: Effort adjustments
After the work effort, the rules SHALL apply in order: risky work is raised to at least `high`; a model chosen by rule `tier-down` or `below-threshold` raises effort to `xhigh`, and one chosen by rule `tier-up` does not, whatever its fit; effort is capped at `xhigh`. The rules MUST NOT produce `low` except by the clamp to the model. The result MUST name the last step that changed the effort: `risk-floor`, `fallback-move` or `clamp`, or `work` when none did.

#### Scenario: Risk floor
- **WHEN** a low unit is marked risky
- **THEN** the effort is `high` with rule `risk-floor`

#### Scenario: Fallback move raises effort
- **WHEN** a medium unit's model is chosen by rule `tier-down`
- **THEN** the effort is `xhigh` with rule `fallback-move`

#### Scenario: Never max
- **WHEN** any work is decided by the rules outside fix round 5 on a model that offers `xhigh`
- **THEN** the effort is not `max`

#### Scenario: Risk floor that changes nothing
- **WHEN** a high unit is marked risky
- **THEN** the effort is `xhigh` with rule `work`

#### Scenario: Move up keeps the effort
- **WHEN** a low unit's model is chosen by rule `tier-up` with fit 0.4
- **THEN** the effort is `medium` with rule `work`

### Requirement: Effort clamp to the model
When the chosen model offers efforts, the rules SHALL clamp the effort to them: the highest offered level at or below the target, else the lowest offered level above it. Only a clamp that changes the effort MUST be recorded; a model offering no effort list leaves the effort unchanged. A clamp is the only way the rules produce `low` or, outside fix round 5, `max`.

#### Scenario: Clamp up when nothing lower is offered
- **WHEN** a medium unit's chosen model offers only `xhigh` and `max`
- **THEN** the effort is `xhigh` with rule `clamp`

#### Scenario: Clamp to the model
- **WHEN** a high unit's chosen model offers only `low`, `medium` and `high`
- **THEN** the effort is `high`, with rule `clamp` and the clamp recorded

### Requirement: Rules session decision
A rules session decision SHALL take the project setting `emptyTier` and the busy candidates, and return:
- the chosen model, the effort, and a reason starting with `rules:`;
- the model rule and the effort rule;
- the tier from the cut points (the requested tier) and the chosen candidate's tier and fit;
- the launch's knowledge score;
- whether the cut points came from the `seed` or the `window`;
- whether the effort was clamped.

It MUST be computed from its inputs only, so the same inputs always give the same decision.

#### Scenario: Decision is complete and repeatable
- **WHEN** the same implementer launch is decided twice with the same candidates, score window and `emptyTier`
- **THEN** both decisions are equal and carry model, effort, rule, effort rule, requested tier, tier, fit, knowledge score, cut-point source and clamp flag

#### Scenario: Tier move is reported
- **WHEN** `emptyTier` is `down` and the cut gives `deep` but the model comes from `broad`
- **THEN** the decision carries requested tier `deep`, tier `broad` and rule `tier-down`

### Requirement: Build mode by rules
The build mode setting SHALL be `auto`, `inline` or `subagent`. For a unit the first match MUST win: a unit override (`unit-override`); a change setting of `inline` or `subagent` (`change-setting`); under `auto`, `subagent` on a retry, which is a fix round of at least 2 (`retry`), with 3 or more units (`unit-count`), with difficulty medium or high (`difficulty`), with main context at least 60% full (`context`), or with the main model's fit on the unit's needs below 0.6 (`main-fit`); otherwise `inline` (`inline`).

#### Scenario: Build mode table

| Setting | Override | Units | Difficulty | Context | Main fit | Fix round | Result |
|---|---|---|---|---|---|---|---|
| auto | – | 2 | low | 0.3 | 0.8 | 1 | `inline`, rule `inline` |
| auto | – | 3 | low | 0.3 | 0.8 | 1 | `subagent`, rule `unit-count` |
| auto | – | 2 | medium | 0.3 | 0.8 | 1 | `subagent`, rule `difficulty` |
| auto | – | 2 | low | 0.6 | 0.8 | 1 | `subagent`, rule `context` |
| auto | – | 2 | low | 0.3 | 0.5 | 1 | `subagent`, rule `main-fit` |
| auto | – | 2 | low | 0.3 | 0.8 | 2 | `subagent`, rule `retry` |
| inline | – | 5 | high | 0.9 | 0.2 | 1 | `inline`, rule `change-setting` |
| subagent | inline | 5 | high | 0.9 | 0.2 | 1 | `inline`, rule `unit-override` |

- **WHEN** each row is decided
- **THEN** the result matches the row

### Requirement: Fix loop steps
The rules SHALL give the step of a unit's fix round, where a round is one finish receipt and round 1 is the first build:
- round 1: a new implementer session;
- rounds 2 and 3: resume the implementer session;
- round 4: a fresh implementer session on the round four offer;
- round 5, and any later round a larger budget allows: resume the round-4 session with effort `max`.

Whether a unit is stuck is decided by its budget in `units-and-evidence`, not here. A round below 1 or not an integer MUST be refused.

#### Scenario: Steps by round
- **WHEN** the steps of rounds 1, 2, 3, 4, 5 and 6 are asked
- **THEN** they are new, resume, resume, fresh, and twice resume the round-4 session with `max`

#### Scenario: Invalid round
- **WHEN** the step of round 0 is asked
- **THEN** it is refused

### Requirement: Fix round four offer
For round 4, the offer SHALL hold only candidates whose tier is above the implementer's tier, with efforts `low` to `xhigh`; `frontier` candidates count only when the frontier switch is on. When no allowed candidate is above the implementer's tier (it is already at the highest allowed tier), the offer MUST hold the candidates of the highest allowed tier present, with effort `xhigh` only.

#### Scenario: Round four goes to a higher tier
- **WHEN** the implementer used a `broad` model and the candidates are `basic`, `broad`, `deep` and `deep`
- **THEN** the offer holds the two `deep` candidates with efforts `low` to `xhigh`, and the rules choose the better-fitting `deep` one at `xhigh` with rule `fix-round-four`

#### Scenario: Round four at the highest allowed tier
- **WHEN** the implementer used a `deep` model, the frontier switch is off, and the candidates are `broad`, `deep` and `frontier`
- **THEN** the offer holds the `deep` candidate with effort `xhigh` only

#### Scenario: No frontier model with the switch on
- **WHEN** the implementer used a `deep` model, the frontier switch is on, and no `frontier` candidate exists
- **THEN** the offer holds the `deep` candidates with effort `xhigh` only

### Requirement: Fix round four by rules
Deciding round 4, the rules SHALL choose the best candidate of the offer's lowest tier that has a usable one, else the best of the whole offer, with rule `fix-round-four` and effort `xhigh`. An empty offer, which happens only with no candidate at all, MUST give `no-candidate`.

#### Scenario: Round four with no candidate
- **WHEN** round 4 is decided with an empty candidate list
- **THEN** the rules decision is an error with code `no-candidate`

### Requirement: Rules run only without a decider answer
The rules SHALL be reached through one caller helper. The helper MUST return a valid decider answer unchanged, with source `decider`, without invoking the rules. Only a failure SHALL invoke the rules, with source `rules`; a failure is a failed decider call, or a valid session answer for which "Used tier" finds no tier to use, which the caller passes to the helper as a failure with code `empty-tier`.

#### Scenario: Decider answered
- **WHEN** the helper gets a successful decider answer
- **THEN** it returns that answer with source `decider`, and the rules function is never called

#### Scenario: Decider failed
- **WHEN** the helper gets a failure with code `timeout`
- **THEN** it calls the rules once and returns their result with source `rules`

#### Scenario: Empty tier
- **WHEN** the helper gets a failure with code `empty-tier`
- **THEN** it calls the rules once and returns their result with source `rules`

### Requirement: Work brief
The rules package SHALL build the work brief of a work item as a structured object from a work brief source of one kind. The brief SHALL hold its `kind` and the fields of that kind, in that kind's order of priority as the scenario "Fields per kind" lists. An empty text or empty list SHALL be left out. Building MUST be pure and deterministic.

#### Scenario: Fields per kind
- **WHEN** a brief of each kind is built from a source with every field filled
- **THEN** it holds these fields, highest priority first:

| Kind | Fields |
|---|---|
| `change-main` | `name`, `summary`, `references`, `notes` |
| `shaping` | `title`, `sources` (each with `title` and `body`), `related` |
| `implementer` | `title`, `description`, `lastFailure` (only when the fix round is at least 2), `acceptance`, `files` |
| `reviewer` | `persona`, `diff` (files: `small` up to 5, `medium` up to 20, else `large`; lines: `small` up to 100, `medium` up to 500, else `large`), `summary` |
| `verifier` | `target`, `scope` |
| `scout` | `question`, `scope` |

#### Scenario: Change main brief
- **WHEN** the brief of a `change-main` source with name `add-login`, summary "Add login", references `#12` and no notes is built
- **THEN** it is `{ kind: "change-main", name: "add-login", summary: "Add login", references: ["#12"] }` with no `notes` field

#### Scenario: Last failure only on a fix round
- **WHEN** the briefs of an implementer on fix round 1 and on fix round 2 with the same last failure are built
- **THEN** only the second holds `lastFailure`

#### Scenario: Diff size as words
- **WHEN** the brief of a reviewer of a diff of 3 files and 40 lines is built
- **THEN** its `diff` is `{ files: "small", lines: "small" }`

#### Scenario: Large diff
- **WHEN** the brief of a reviewer of a diff of 30 files and 2000 lines is built
- **THEN** its `diff` is `{ files: "large", lines: "large" }`

### Requirement: Work brief bound
A work brief SHALL be bounded per field: a long text field (`summary`, `description`, a source `body`, `lastFailure`, `question`) to 2000 characters, a short one (`name`, `title`, a source `title`, `target`, `scope`, each string list item) to 300 characters, and each list to its first 20 items. A cut text SHALL end with `…`. The same bounds SHALL apply to a brief given whole.

#### Scenario: Long summary is cut
- **WHEN** a `change-main` source has a 9000-character summary
- **THEN** the brief's summary is 2000 characters ending with `…`, and the brief holds `truncated: true`

#### Scenario: Long list keeps its first items
- **WHEN** a `change-main` source has 30 short references
- **THEN** the brief holds the first 20 references and `truncated: true`

#### Scenario: Given brief is bounded
- **WHEN** a brief with a 6000-character summary is given whole and bounded
- **THEN** its summary is cut to 2000 characters and it holds `truncated: true`

### Requirement: Work brief total bound
While the JSON of a work brief, counted with the `truncated` mark it will carry, is longer than 4000 characters, its lowest-priority field SHALL be dropped. A brief with any cut text, dropped item or dropped field SHALL hold `truncated: true`; a brief within every bound SHALL be returned unchanged.

#### Scenario: Lowest priority dropped first
- **WHEN** a `change-main` source has a 1500-character summary and 20 notes of 300 characters
- **THEN** the brief holds the name and the full summary, no `notes` field, `truncated: true`, and its JSON is at most 4000 characters

#### Scenario: Mark counts toward the bound
- **WHEN** a brief whose JSON is 3995 characters before any mark needs one cut
- **THEN** its JSON with `truncated: true` is at most 4000 characters

#### Scenario: Brief within the bounds is unchanged
- **WHEN** a brief whose fields are all within their bounds and whose JSON is under 4000 characters is bounded
- **THEN** it is returned unchanged, without `truncated`

### Requirement: Risk signals from files
The rules SHALL derive risk signals from file paths: `migration` when any file ends `.sql` or has a path segment `migrations`, the test of the `data` tag in "Unit tags inferred from files". The derivable signals SHALL be `RISK_SIGNALS`: `migration`. Each signal SHALL be listed once, and no other signal MUST be derived.

#### Scenario: Migration path
- **WHEN** the signals of `src/app.ts` and `db/migrations/002_add.ts` are derived
- **THEN** they are `["migration"]`

#### Scenario: SQL file
- **WHEN** the signals of `schema.sql` are derived
- **THEN** they are `["migration"]`

#### Scenario: Signal listed once
- **WHEN** the signals of `a.sql` and `db/migrations/001.ts` are derived
- **THEN** they are `["migration"]`

#### Scenario: No signal
- **WHEN** the signals of `src/auth/login.ts`, `.github/workflows/release.yml` and `web/Button.svelte` are derived
- **THEN** they are empty

#### Scenario: Same test as the data tag
- **WHEN** a file infers the `data` tag
- **THEN** it derives the signal `migration`, and a file that does not infer `data` derives none

### Requirement: Risk signal meanings
Each risk signal SHALL have a fixed meaning sent to the decider with it. `migration` SHALL mean: changes a database schema or data migration; applied when released, and reverting the code does not undo it.

#### Scenario: Meaning of migration
- **WHEN** the meaning of `migration` is read
- **THEN** it says the change touches a database schema or data migration that reverting the code does not undo

### Requirement: Used tier
The rules SHALL use the tier from the cut points when it has a candidate, free or busy. When it has none, they SHALL use the nearest tier with a candidate in the direction of the project setting `emptyTier` (`up` or `down`), else the nearest one in the other direction. A move MUST NOT go to `frontier`. With no tier to use, or when every candidate of the used tier is busy, the result SHALL be an error with code `no-candidate`. Fix round 4 SHALL follow "Fix round four by rules" instead.

#### Scenario: Tier moves down, never to frontier
- **WHEN** `emptyTier` is `down`, the cut gives `deep`, there is no `deep` candidate, a `frontier` candidate fits 0.9 and a `broad` one fits 0.7
- **THEN** the `broad` candidate is chosen with rule `tier-down`

#### Scenario: Only frontier candidates outside a frontier cut
- **WHEN** the cut gives `broad` and every candidate is `frontier`
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Empty tier moves up
- **WHEN** `emptyTier` is `up`, the cut gives `basic` and the candidates are `broad` and `deep`
- **THEN** the `broad` candidate is chosen with rule `tier-up`

#### Scenario: Setting picks the direction
- **WHEN** the cut gives `broad` and the candidates are `basic` and `deep`
- **THEN** with `emptyTier` `up` the `deep` candidate is chosen with rule `tier-up`, and with `down` the `basic` one with rule `tier-down`

#### Scenario: Other direction as a last resort
- **WHEN** `emptyTier` is `up`, the cut gives `deep` and the candidates are `basic` and `broad`; and `emptyTier` is `down`, the cut gives `basic` and the candidates are `broad` and `deep`
- **THEN** the `broad` candidate is chosen in both cases, with rule `tier-down` in the first and `tier-up` in the second

#### Scenario: Weak fit does not leave the tier
- **WHEN** the cut gives `deep`, the only `deep` candidate fits 0.4 and a `broad` one fits 0.9
- **THEN** the `deep` candidate is chosen with rule `below-threshold`, whatever `emptyTier` is

#### Scenario: Busy tier is not empty
- **WHEN** `emptyTier` is `up`, the cut gives `basic`, the only `basic` candidate is busy and a `broad` one is free
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Busy target of a move is waited for
- **WHEN** `emptyTier` is `up`, the cut gives `basic`, there is no `basic` candidate, the only `broad` one is busy and a `deep` one is free
- **THEN** the result is an error with code `no-candidate`

### Requirement: Model choice in the used tier
Inside the used tier the rules SHALL choose the best usable free candidate (fit at least 0.6), else the best free one. The result MUST name the tier from the cut points and its rule: `tier-up` or `tier-down` for a move, whatever the fit; `cut` or `frontier` inside the tier from the cut points; `below-threshold` there for a fit under 0.6; and `fix-round-four` in round 4.

#### Scenario: Best fit in the cut tier
- **WHEN** the cut gives `broad`, and the `broad` candidates have fits 0.7 and 0.9
- **THEN** the one with fit 0.9 is chosen with rule `cut`

#### Scenario: Cut gives frontier
- **WHEN** the cut gives `frontier` and a usable `frontier` candidate exists
- **THEN** it is chosen with rule `frontier`

#### Scenario: Nothing reaches the threshold
- **WHEN** the cut gives `broad` and its two candidates fit 0.3 and 0.5
- **THEN** the one with fit 0.5 is chosen with rule `below-threshold`
