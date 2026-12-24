## MODIFIED Requirements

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
