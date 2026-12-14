## ADDED Requirements

### Requirement: Work brief
The rules package SHALL build the work brief of a work item as a structured object from a work brief source of one kind, with these fields in this order of priority:

| Kind | Fields |
|---|---|
| `change-main` | `name`, `summary`, `references`, `notes` |
| `shaping` | `title`, `sources` (each with `title` and `body`), `related` |
| `implementer` | `title`, `description`, `lastFailure` (only when the fix round is at least 1), `acceptance`, `files` |
| `reviewer` | `persona`, `diff` (files: `small` up to 5, `medium` up to 20, else `large`; lines: `small` up to 100, `medium` up to 500, else `large`), `summary` |
| `verifier` | `target`, `scope` |
| `scout` | `question`, `scope` |

The brief SHALL hold its `kind`. An empty text or empty list SHALL be left out. Building MUST be pure and deterministic.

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
A work brief SHALL be bounded: a long text field (`summary`, `description`, a source `body`, `lastFailure`, `question`) to 2000 characters, a short one (`name`, `title`, a source `title`, `target`, `scope`, each string list item) to 300 characters, and each list to its first 20 items. While its JSON, counted with the `truncated` mark it will carry, is longer than 4000 characters, the lowest-priority field SHALL be dropped. A cut text SHALL end with `…`, and a brief with any cut, dropped item or dropped field SHALL hold `truncated: true`. The same bounds SHALL apply to a brief given whole.

#### Scenario: Long summary is cut
- **WHEN** a `change-main` source has a 9000-character summary
- **THEN** the brief's summary is 2000 characters ending with `…`, and the brief holds `truncated: true`

#### Scenario: Lowest priority dropped first
- **WHEN** a `change-main` source has a 1500-character summary and 20 notes of 300 characters
- **THEN** the brief holds the name and the full summary, no `notes` field, `truncated: true`, and its JSON is at most 4000 characters

#### Scenario: Mark counts toward the bound
- **WHEN** a brief whose JSON is 3995 characters before any mark needs one cut
- **THEN** its JSON with `truncated: true` is at most 4000 characters

#### Scenario: Long list keeps its first items
- **WHEN** a `change-main` source has 30 short references
- **THEN** the brief holds the first 20 references and `truncated: true`

#### Scenario: Brief within the bounds is unchanged
- **WHEN** a brief whose fields are all within their bounds and whose JSON is under 4000 characters is bounded
- **THEN** it is returned unchanged, without `truncated`

#### Scenario: Given brief is bounded
- **WHEN** a brief with a 6000-character summary is given whole and bounded
- **THEN** its summary is cut to 2000 characters and it holds `truncated: true`
