## ADDED Requirements

### Requirement: Pinned flows read
The packs service SHALL provide `flows(versionIds)` returning, for each given id that names a stored pack version, its id, its version number and the phase ids of its manifest in flow order; the entries SHALL be in any order. Ids that name no version SHALL be absent from the result, and duplicate ids SHALL give one entry. The read MUST use one repository query whatever the number of ids, MUST read no other version than the given ones, and an empty list SHALL return an empty result.

#### Scenario: Flows of the given versions
- **WHEN** versions `v1` (phases `define`, `build`) and `v2` (phases `define`, `build`, `review`) of one pack are stored, with a third version `v3`, and `flows` is called with `v2`, `v1` and `v2`
- **THEN** the result holds exactly `v1` with number 1 and phase ids `define`, `build`, and `v2` with number 2 and phase ids `define`, `build`, `review`

#### Scenario: Unknown version is absent
- **WHEN** `flows` is called with `v1` and an id that names no version
- **THEN** the result holds only `v1`

#### Scenario: One query for any number of versions
- **WHEN** `flows` is called with 1 version id and then with 20 version ids
- **THEN** both calls make one repository read each, counted through a counting repository, and a call with no id returns an empty result

## MODIFIED Requirements

### Requirement: Traced pack commands
Install, update, pin resolution, the list read and the pinned flows read SHALL run inside a span through the `Tracer` port (`packs.install`, `packs.update`, `packs.resolve`, `packs.list`, `packs.flows`) with the pack id as an attribute (for `packs.flows`, the number of distinct given ids as `pack.versions`), and failures MUST be logged through the `Logger` port without secrets.

#### Scenario: Install is traced
- **WHEN** a pack is installed with a recording `Tracer`
- **THEN** a span `packs.install` is recorded with the pack id attribute

#### Scenario: Pinned flows read is traced
- **WHEN** `flows` is called with two version ids and a recording `Tracer`
- **THEN** a span `packs.flows` is recorded with attribute `pack.versions` equal to 2
