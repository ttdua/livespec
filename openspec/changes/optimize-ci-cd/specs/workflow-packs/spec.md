## MODIFIED Requirements

### Requirement: Packs package
The repository SHALL contain the workspace package `@livespec/packs` at `packages/packs`, following the workspace package conventions, with a root entry (domain types, catalog, validation, service, migrations, SQLite repositories), `@livespec/packs/fakes` (in-memory repositories and holder source) and `@livespec/packs/testing` (contract suites). It MUST NOT import `@livespec/di`.

#### Scenario: Entries are importable
- **WHEN** a test imports the root entry, `@livespec/packs/fakes` and `@livespec/packs/testing`
- **THEN** each resolves and `task check` passes

### Requirement: Holder source port
The package SHALL define a `HolderSource` port returning, for a project id, the holders of the pack lock: each holder has a kind (`change` for a started and not closed change, `shaping` for an open Shaping), an id and a title when known. It SHALL ship an in-memory fake, and a contract suite that the fake passes in `task test:unit`. `change-lifecycle` provides the source for changes and `shaping` the source for Shapings; the composition root binds both.

#### Scenario: Fake passes the contract
- **WHEN** `task test:unit` runs
- **THEN** the `HolderSource` contract suite runs against the in-memory fake and passes

### Requirement: Pack skills adapter
The package SHALL provide the real `PackSkills` adapter over stored versions: for a pack version id, a phase id and a session role it SHALL return the skills the manifest names for that phase and role, required first then optional, in manifest order, from the stored snapshot, or `not-found` for an unknown version. A phase or role without skills yields an empty list. The adapter MUST pass `describePackSkillsContract` from `@livespec/skills/testing`.

#### Scenario: Skills follow the manifest order
- **WHEN** skills are requested for a phase and a role of a stored version whose manifest lists required skills `a`, `b` and optional skills `c`
- **THEN** the result is `a`, `b`, `c` in that order

#### Scenario: Unknown version is not found
- **WHEN** skills are requested for a version id that does not exist
- **THEN** the adapter returns `not-found`

#### Scenario: Adapter passes the contract
- **WHEN** `task test:unit` runs
- **THEN** `describePackSkillsContract` runs against the adapter with a stored version and passes

### Requirement: Packs persistence
The package SHALL contribute the migration set `packs` creating the tables `workflow_pack` and `workflow_pack_version`, with a SQLite repository and an in-memory fake that pass the same contract suite. Migration names MUST follow the store's naming rule.

#### Scenario: Repositories pass the contract
- **WHEN** `task test:unit` runs
- **THEN** the repository contract suite runs against the SQLite and in-memory repositories and passes

#### Scenario: Versions survive restart
- **WHEN** a pack is installed, the store is closed and reopened
- **THEN** the pack and its versions are unchanged
