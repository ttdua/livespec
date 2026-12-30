## ADDED Requirements

### Requirement: Draft delta revision
A change's draft delta SHALL have a revision, 0 before the first write. Every accepted write and every apply or discard of a written delta SHALL raise it by 1 in the same transaction; a refused write MUST NOT. It MUST never fall. The service SHALL read a change's draft in a project as its operations with the revision and the time of the last write, or nothing when the change has no operation in that project.

#### Scenario: Revision follows writes
- **WHEN** a change adds a term, is refused a write with `spec-locked`, and changes the term
- **THEN** its revision is 2

#### Scenario: Emptied delta
- **WHEN** a change adds a term and then removes it
- **THEN** its draft reads as nothing, and the next added term is at revision 3

#### Scenario: Existing delta after the migration
- **WHEN** a database holding a delta of change `c1` is migrated
- **THEN** the draft of `c1` is at revision 1

### Requirement: Delta writes inside a caller's transaction
The package SHALL export a delta write that runs inside a unit of work of `@livespec/store` whose database includes the docs tables, with the rules, refusals, locks and events of the service's own write. It MUST read and write only through that unit and record its events on it for the caller to publish after commit. A refusal MUST have written and recorded nothing. The service's own write SHALL run the same decisions.

#### Scenario: Write rolls back with the caller
- **WHEN** a caller's unit writes an operation that takes a lock and then throws
- **THEN** the delta, the revision and the locks are unchanged and no event is published

#### Scenario: Refused write in a unit
- **WHEN** a caller's unit makes a write refused with `spec-locked`, then an accepted one, and commits
- **THEN** the delta holds only the second operation, and the unit recorded only its events

### Requirement: Content schemas without storage
The entry `@livespec/durable-docs/content` SHALL export, for each document kind, the schema of its written content that refuses unknown keys, built from the schemas the package decodes with. It MUST NOT reach `kysely` or `@livespec/store`.

#### Scenario: Unknown key refused
- **WHEN** a glossary term with the extra key `owner` is parsed with its schema
- **THEN** parsing fails with an issue at `owner`

#### Scenario: Entry is storage-free
- **WHEN** the import graph of the entry is inspected
- **THEN** it imports nothing from `kysely` or `@livespec/store`

## MODIFIED Requirements

### Requirement: Durable docs storage
The durable docs SHALL be stored in SQLite tables of module `docs`, created by migration `202612080100_docs_create_tables`; the revisions of draft deltas SHALL be stored in a table added by a later migration of the module. A SQLite repository and an in-memory repository SHALL pass the same repository contract tests. Each delta write with its locks, each apply and each discard MUST be atomic. Both repositories SHALL read the operations of every change of a project in one query.

#### Scenario: Migration applies after earlier modules
- **WHEN** a database that already ran the store, `forge` and `projects` migrations is migrated with the `docs` migrations
- **THEN** the five `docs_` tables exist and the earlier tables are unchanged

#### Scenario: Repositories behave the same
- **WHEN** the same sequence of delta writes, applies and discards runs on the SQLite repository and on the in-memory repository
- **THEN** both return the same living docs, histories, deltas and locks

#### Scenario: Failed apply rolls back
- **WHEN** the repository fails while writing the second version of an apply
- **THEN** no version of that apply exists and the delta and locks are unchanged

#### Scenario: Open ops read in one query
- **WHEN** a project has open deltas for three changes and the repository reads the project's open operations
- **THEN** the SQLite repository runs one query over `docs_delta_ops` and both repositories return the same operations in change id then `seq` order
