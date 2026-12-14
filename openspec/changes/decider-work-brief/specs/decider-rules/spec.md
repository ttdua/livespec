## ADDED Requirements

### Requirement: Work brief
The rules package SHALL render the work brief of a work item as markdown text from a work brief source of one kind, its sections in this order of priority:

| Kind | Sections |
|---|---|
| `change-main` | name, summary, references, notes |
| `shaping` | title, sources (title and body of each), related issues |
| `implementer` | title, description, acceptance, files, last failure (only when the fix round is at least 1) |
| `reviewer` | persona, diff size (files and lines), summary |
| `verifier` | target, scope |
| `scout` | question, scope |

An empty or absent section SHALL be left out. Rendering MUST be pure and deterministic.

#### Scenario: Change main brief
- **WHEN** the brief of a `change-main` source with name `add-login`, summary "Add login", references `#12` and no notes is rendered
- **THEN** it holds sections for the name, the summary and the references, in that order, and no notes section

#### Scenario: Last failure only on a fix round
- **WHEN** the briefs of an implementer on fix round 0 and on fix round 2 with the same last failure are rendered
- **THEN** only the second holds the last failure section

### Requirement: Work brief bound
A rendered work brief MUST NOT exceed 4000 characters. When it would, sections SHALL be kept whole in priority order while they fit; the first section that does not fit SHALL be cut to the room left, and every later section SHALL be dropped. A cut brief SHALL end with the line `[truncated]` within the bound. The same bound SHALL apply to a brief given as text, cut at the end.

#### Scenario: Lowest priority dropped first
- **WHEN** a `change-main` source has a 1000-character summary and 5000 characters of notes
- **THEN** the brief holds the name and the full summary, the start of the notes, ends with `[truncated]` and is at most 4000 characters

#### Scenario: Later sections dropped after a cut
- **WHEN** a `change-main` source has a 9000-character summary and two references
- **THEN** the brief holds the name and the start of the summary, no references section, ends with `[truncated]` and is at most 4000 characters

#### Scenario: Given text is bounded
- **WHEN** a brief of 6000 characters is bounded
- **THEN** the result is at most 4000 characters and ends with `[truncated]`
