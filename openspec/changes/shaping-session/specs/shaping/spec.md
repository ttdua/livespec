## MODIFIED Requirements

### Requirement: Opening a Shaping
Opening a Shaping SHALL take a project id, a non-empty title, at least one source and an optional idempotency key, and SHALL validate the whole input, reporting every problem in one `invalid-shaping` error whose `details.issues` lists dotted field paths and messages. A source SHALL be an `issue` (number, version, title), a `message` (message id, version) or a `reference` (reference string, version), where the version is a non-empty string. Any source MAY also carry `content`, the text the caller read for that version (an issue body or a message text), a non-empty string of at most 20 000 characters, and `tags`, a list of distinct capability tags (`investigation`, `specification`, `planning`, `writing`, `verification`, `backend`, `frontend`, `data`, `infrastructure`, `testing`, `debugging`, `code-review`, `security-review`, `ui-design`); content over the bound, empty content, an unknown tag and a repeated tag MUST be refused with issues at `sources.<i>.content` and `sources.<i>.tags.<j>`. The Shapings package MUST NOT read the forge to fill them. The order SHALL be: validate the input; when a key is given and a Shaping of the project was opened with it, return that Shaping; resolve the project's pack pin through the `PackPins` port, where `project-not-found` and `pack-not-installed` MUST be returned unchanged and store nothing; store. The key lookup SHALL be repeated inside the storing transaction. The Shaping, its sources with their content and tags, an `opened` timeline row (and an `activated` row when it opens active), and one Shapings version bump SHALL be written in one transaction, and `shaping.opened` SHALL be published after commit. A repeated idempotency key in the same project MUST return the Shaping opened with it, unchanged whatever the new valid input, and store nothing; invalid input is refused first.

#### Scenario: Open from issues
- **WHEN** a Shaping titled `Rate limits` is opened in project `p1` with issue sources #12 (version `2026-12-01T10:00Z`) and #15
- **THEN** it is stored with both sources and their versions, its timeline has one `opened` row, and one `shaping.opened` event with its id is published

#### Scenario: Open from a routed message
- **WHEN** a Shaping is opened with one `message` source `m-7` version `1`
- **THEN** it is stored with that source

#### Scenario: Source content and tags are kept
- **WHEN** a Shaping is opened with issue #12 carrying content "Limit requests per IP" and tags `backend` and `security-review`, and message `m-7` with no content or tags
- **THEN** `get` returns #12 with that content and those tags in that order, and `m-7` with neither

#### Scenario: Invalid content and tags are refused
- **WHEN** a Shaping is opened with a source whose content has 20 001 characters and whose tags are `backend`, `cooking` and `backend`
- **THEN** the result is `invalid-shaping` with issues at `sources.0.content`, `sources.0.tags.1` and `sources.0.tags.2`, and nothing is stored

#### Scenario: Invalid input lists every issue
- **WHEN** a Shaping is opened with an empty title and no source
- **THEN** the result is `invalid-shaping` with issues at `title` and `sources` and nothing is stored

#### Scenario: Repeated idempotency key
- **WHEN** a Shaping is opened twice with key `route:m-7`
- **THEN** both calls return the same Shaping, only one Shaping exists and one `shaping.opened` event was published

### Requirement: Adding sources
Adding sources to a queued or active Shaping SHALL validate them as opening does, refusing a content or tag problem with `invalid-shaping` at `sources.<i>.content` or `sources.<i>.tags.<j>`, store each new source with its version, content and tags, record a `sources-added` row and publish `shaping.step-recorded` with step `sources-added`. A source equal in kind, ref and version to a stored one SHALL be skipped, whatever its content and tags; a known source with a new version SHALL be stored as a new version with its own content and tags. Adding sources to an approved or declined Shaping MUST be refused with `shaping-closed`.

#### Scenario: A new version of an issue is kept
- **WHEN** issue #12 version `v1` is a source and #12 version `v2` is added
- **THEN** the Shaping lists #12 at version `v2` and both versions are stored

#### Scenario: Same source twice records once
- **WHEN** issue #12 version `v1` is added again
- **THEN** the call succeeds and nothing is stored or published

#### Scenario: Same version with other content is skipped
- **WHEN** issue #12 version `v1` with content "A" is a source and #12 version `v1` with content "B" is added
- **THEN** nothing is stored and `get` still returns content "A"

#### Scenario: A new version brings its own content
- **WHEN** issue #12 version `v1` with content "A" and tag `backend` is a source and #12 version `v2` with content "B" and no tags is added
- **THEN** `get` returns #12 at version `v2` with content "B" and no tags

### Requirement: Shaping list read
`listShapings(projectId)` SHALL return every Shaping of the project in one call, ordered by open time then id, each with its title, stage, derived status, round, sources (latest version of each, with their tags and without their content), related issue count, finding counts by status, pin, outcome (created and amended changes with names) and its open, activation, close and last update times. It MUST read with a fixed number of queries and call the `ShapingSignals` port once per call, whatever the number of Shapings. An unknown project SHALL return an empty list. `get(id)` SHALL return one Shaping with its sources (latest version of each, with their content and tags), related issues, findings and current brief, and `timeline(id)` its rows in order. Sources stored before content and tags existed SHALL read back without them.

#### Scenario: One call, every status
- **WHEN** a project has 1 Shaping and then 20 Shapings and `listShapings` is called each time
- **THEN** each row carries its status, and both calls make the same number of repository queries and one call to the signals port

#### Scenario: The list leaves content out
- **WHEN** a Shaping has issue #12 with content "Limit requests per IP" and tag `backend`, and `listShapings` is called
- **THEN** its row lists #12 with tag `backend` and no content

#### Scenario: Restart keeps content and tags
- **WHEN** a Shaping is opened with a source carrying content and tags, the store is closed and reopened by a new service, and `get` is called
- **THEN** the source reads back with the same content and tags
