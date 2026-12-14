## ADDED Requirements

### Requirement: Work brief
The rules package SHALL build the work brief of a work item as a structured object from a work brief source of one kind. The brief SHALL hold its `kind` and the fields of that kind, in that kind's order of priority as the scenario "Fields per kind" lists. An empty text or empty list SHALL be left out. Building MUST be pure and deterministic.

#### Scenario: Fields per kind
- **WHEN** a brief of each kind is built from a source with every field filled
- **THEN** it holds these fields, highest priority first:

| Kind | Fields |
|---|---|
| `change-main` | `name`, `summary`, `references`, `notes` |
| `shaping` | `title`, `sources` (each with `title` and `body`), `related` |
| `implementer` | `title`, `description`, `lastFailure` (only when the fix round is at least 1), `acceptance`, `files` |
| `reviewer` | `persona`, `diff` (files: `small` up to 5, `medium` up to 20, else `large`; lines: `small` up to 100, `medium` up to 500, else `large`), `summary` |
| `verifier` | `target`, `scope` |
| `scout` | `question`, `scope` |

#### Scenario: Change main brief
- **WHEN** the brief of a `change-main` source with name `add-login`, summary "Add login", references `#12` and no notes is built
- **THEN** it is `{ kind: "change-main", name: "add-login", summary: "Add login", references: ["#12"] }` with no `notes` field

#### Scenario: Last failure only on a fix round
- **WHEN** the briefs of an implementer on fix round 0 and on fix round 2 with the same last failure are built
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
