# workflow-packs Specification

## Purpose

Defines `@livespec/packs`, the workflow pack layer of the livespec workbench: a pack manifest (phases with phase kinds, gates, checks from the core check catalog, loops and limits, skills per role and phase, subagent policy, prompt fragments) validated with field paths; immutable pack versions with a skills snapshot, updated from source with a breaking-update rule; the bundled `agent-skills` default pack; resolution of a project's `workflowPack` setting to the pack's current version for the pin taken at Start and at Shaping open; the pack switch guard fed by holder sources; a one-call list read for the UI; the real `PackSkills` adapter; SQLite persistence with in-memory fakes; and traced commands.

## Requirements

### Requirement: Packs package
The repository SHALL contain the workspace package `@livespec/packs` at `packages/packs`, following the workspace package conventions, with a root entry (domain types, catalog, validation, service, migrations, SQLite repositories), `@livespec/packs/fakes` (in-memory repositories and holder source) and `@livespec/packs/testing` (contract suites). It MUST NOT import `@livespec/di`.

#### Scenario: Entries are importable
- **WHEN** a test imports the root entry, `@livespec/packs/fakes` and `@livespec/packs/testing`
- **THEN** each resolves and `task check` passes

### Requirement: Core check catalog
The package SHALL export the core check catalog: twelve named checks, each with the phase kinds it is allowed in. The catalog owns names and kinds only; it MUST NOT run any check.

#### Scenario: Catalog matches the platform design
- **WHEN** the catalog is read
- **THEN** it holds exactly `spec-format` (`specify`), `capabilities-match-diff` (`specify`), `product-impact`, `glossary-terms` and `behavior-change` (each `specify` and `review`), `units-format`, `coverage`, `unit-classification`, `verify-red-on-base` and `size-limits` (each `plan`), `review-clean` (`review`) and `durable-docs` (`ship`)

### Requirement: Pack manifest
A pack manifest SHALL define a non-empty `name`, an ordered non-empty list of phases, `loops` and `limits`. Each phase SHALL have a unique non-empty `id`, one `kind` from the phase kinds `specify`, `plan`, `build`, `review` and `ship`, a `gate` of `human`, `self` or `escalating`, a list of `checks`, `skills` per session role (`required` and `optional` skill names), a `subagents` policy and prompt `fragments`. Names, ids and fragment keys MUST be non-empty strings. 

#### Scenario: Valid manifest is accepted
- **WHEN** a manifest with phases of kinds `specify`, `plan`, `build`, `review` and `ship`, valid gates, catalog checks and skill names is validated
- **THEN** validation succeeds and returns the parsed manifest

### Requirement: Manifest field shapes
Manifest fields SHALL have these shapes: `loops` and `limits` map names to non-negative integers; `skills` maps session roles to lists `required` and `optional` of skill names; `subagents` is a list of entries with a session `role`, a `mode` (`auto` or `always`), and optional `when`, `skills` and `advisory`; `fragments` maps keys to strings. Any other field is unknown.

#### Scenario: Wrong role key is refused
- **WHEN** a phase's `skills` has the key `wizard`, which is not a session role
- **THEN** it is refused with an issue at the path `phases.0.skills.wizard`

#### Scenario: Negative limit is refused
- **WHEN** `loops` holds a negative number
- **THEN** it is refused with an issue at that entry's path

### Requirement: Manifest validation with field paths
A manifest SHALL be validated as a whole before anything is stored. An invalid manifest MUST be refused with one `invalid-manifest` error whose `details.issues` lists every problem, each as a dotted field path from the manifest root and a message; unknown fields and duplicate phase ids are problems too. A refused manifest MUST NOT create a version.

#### Scenario: Every invalid field is reported
- **WHEN** a manifest has a phase `phases.1` with kind `deploy` and gate `maybe`
- **THEN** it is refused with issues at the paths `phases.1.kind` and `phases.1.gate`

#### Scenario: Unknown field is refused
- **WHEN** a manifest has a top-level field `colour`
- **THEN** it is refused with an issue at path `colour`

#### Scenario: Duplicate phase id is refused
- **WHEN** two phases share the id `build`
- **THEN** it is refused with an issue at the path of the second phase's `id`

### Requirement: Checks are limited to the catalog
Every check named by a phase SHALL exist in the core check catalog and SHALL be allowed in that phase's kind. A check outside the catalog, or in a phase kind it is not allowed in, MUST be refused as an issue at the check's path (for example `phases.2.checks.0`) naming the check and, for the second case, its allowed kinds.

#### Scenario: Unknown check is refused
- **WHEN** a phase lists the check `lint-clean`
- **THEN** it is refused with an issue at that check's path naming `lint-clean`

#### Scenario: Check in a disallowed phase kind is refused
- **WHEN** a `build` phase lists the check `spec-format`
- **THEN** it is refused with an issue at that check's path naming `spec-format` and the allowed kind `specify`

### Requirement: Manifest loader
The loader SHALL parse a pack source (a manifest file as YAML text plus the snapshot files) with an injected YAML parser, validate the manifest as above, and refuse a manifest that references a skill (in phase skills or in the subagent policy) that is absent from the snapshot, as an issue at the reference's path. Unparsable YAML MUST be refused with `invalid-manifest` and an issue at path `` (the root).

#### Scenario: Missing skill is refused
- **WHEN** a phase requires the skill `x` and the snapshot holds no skill `x`
- **THEN** loading is refused with an issue at that skill reference's path naming `x`

#### Scenario: Unparsable YAML is refused
- **WHEN** the manifest text is not valid YAML
- **THEN** loading is refused with `invalid-manifest` and one issue at the root path ``

### Requirement: Immutable pack versions
Installing a pack SHALL store the pack (id = manifest `name`) and a version with the parsed manifest, skills snapshot, source revision and install time. A stored version MUST NOT be changed or deleted. The pack's current version is its highest version.

#### Scenario: First install creates version 1
- **WHEN** a valid pack source is installed
- **THEN** the pack exists with version 1 holding the manifest and skills snapshot

#### Scenario: Stored versions cannot change
- **WHEN** the repository is asked to write or delete a stored version
- **THEN** it refuses, and the version is unchanged

### Requirement: Install creates versions only for new content
Installing content identical to the current version (same manifest and skills snapshot, whatever the source revision) SHALL create nothing; changed content SHALL create the next version number.

#### Scenario: Identical reinstall creates nothing
- **WHEN** the same content is installed again
- **THEN** no version is added and the call reports the existing version

#### Scenario: Newer revision with identical content creates nothing
- **WHEN** content identical to the current version is installed with a different source revision
- **THEN** no version is added

#### Scenario: Changed content creates a new version
- **WHEN** content that differs from version 1 and passes validation is installed
- **THEN** version 2 exists and version 1 is unchanged

### Requirement: Install refuses a different source
Installing into an existing pack id SHALL be refused with `source-mismatch`, storing nothing, when the install's source differs from the pack's recorded source (compared as git url and ref, folder path, or `bundled`). The error details MUST name the pack id, the recorded source and the given source.

#### Scenario: Install refuses a different source
- **WHEN** a pack `p` recorded with a git source is installed from another git source whose manifest is named `p`
- **THEN** the install fails with `source-mismatch` naming `p`, the recorded source and the given source, and no version is added

#### Scenario: Bundled name is not taken over by a git source
- **WHEN** a git source whose manifest is named `agent-skills` is installed after the bundled pack
- **THEN** the install fails with `source-mismatch` and the current version of `agent-skills` is unchanged

#### Scenario: Same source reinstall is not a mismatch
- **WHEN** a pack is installed again from its recorded source with changed content
- **THEN** the next version is created

### Requirement: Update from source
Updating a pack SHALL fetch its source, load it as above and install it as the next version. An update MUST be refused as `breaking-update`, installing nothing and naming the missing skills, when the new snapshot lacks a skill that the current version's manifest references. Skills the current manifest does not reference MAY be absent from the new snapshot.

#### Scenario: Update adds a version
- **WHEN** a pack's source changed and the new content is valid and keeps every referenced skill
- **THEN** a new version is created and versions already in use keep their content

#### Scenario: Update removing a referenced skill is breaking
- **WHEN** the new snapshot lacks a skill that a phase of the current manifest requires
- **THEN** the update fails with `breaking-update` naming that skill and no version is created

#### Scenario: Update dropping an unreferenced skill is allowed
- **WHEN** the new snapshot lacks a skill that the current manifest does not reference
- **THEN** the update succeeds and creates a new version

#### Scenario: Unknown pack is refused
- **WHEN** an update is requested for a pack id that is not installed
- **THEN** it fails with `pack-not-installed`

#### Scenario: Unreachable source fails
- **WHEN** the source cannot be fetched
- **THEN** the update fails with `source-unavailable` and creates nothing

### Requirement: Bundled agent-skills pack
The application SHALL ship the `agent-skills` pack (addyosmani/agent-skills at a pinned commit, recorded as the source revision) and install it as the default pack at start. It MUST load and validate with the same rules as any pack, and installing it again unchanged creates nothing.

#### Scenario: Bundled pack loads and validates
- **WHEN** the bundled pack is loaded
- **THEN** validation succeeds, its phases (ids `define`, `plan`, `build`, `review` and `ship`) have the kinds `specify`, `plan`, `build`, `review` and `ship`, and every skill the manifest references exists in its snapshot

#### Scenario: Bundled pack is installed once
- **WHEN** the application starts twice on the same database
- **THEN** pack `agent-skills` has exactly one version

### Requirement: Pin resolution
Resolving a pin SHALL take a project id, read the project's `workflowPack` setting and return the pack's current version id, version number and pack id. It MUST fail with `project-not-found` for an unknown project and with `pack-not-installed` when the setting names a pack that is not installed. The result is a value for the caller to store; this capability MUST NOT store a pin on a change or a Shaping.

#### Scenario: Current version is resolved
- **WHEN** a project uses `agent-skills` and the pack has versions 1 and 2
- **THEN** resolving returns version 2

#### Scenario: Unknown project is refused
- **WHEN** a pin is resolved for a project id that does not exist
- **THEN** resolving fails with `project-not-found`

#### Scenario: Uninstalled pack is refused
- **WHEN** a project's setting names a pack that is not installed
- **THEN** resolving fails with `pack-not-installed`

### Requirement: Holder source port
The package SHALL define a `HolderSource` port returning, for a project id, the holders of the pack lock: each holder has a kind (`change` for a started and not closed change, `shaping` for an open Shaping), an id and a title when known. It SHALL ship an in-memory fake, and a contract suite that the fake passes in `task test:unit`. `change-lifecycle` provides the source for changes and `shaping` the source for Shapings; the composition root binds both.

#### Scenario: Fake passes the contract
- **WHEN** `task test:unit` runs
- **THEN** the `HolderSource` contract suite runs against the in-memory fake and passes

### Requirement: Pack switch guard
Before a project's `workflowPack` setting is stored, the pack switch guard SHALL read the holders of the project from every holder source and refuse the switch with `pack-switch-refused` when any exists, with `details.holders` naming each holder's kind, id and title (when known). It MUST refuse a pack that is not installed with `pack-not-installed`. The guard SHALL run inside the unit of work that stores the setting, and it and the store-backed holder sources MUST read through that unit's transaction. A switch to the pack already set is not a switch and is not guarded.

#### Scenario: Switch is refused while a holder exists
- **WHEN** a started change `c-1` of the project exists and the project's pack is changed to another installed pack
- **THEN** the switch is refused with `pack-switch-refused` naming change `c-1`

#### Scenario: Switch is allowed without holders
- **WHEN** no holder exists and the pack is changed to another installed pack
- **THEN** the guard passes

#### Scenario: Several holders are all named
- **WHEN** a started change and an open Shaping exist
- **THEN** the refusal names both

#### Scenario: Uninstalled pack is refused
- **WHEN** the project's pack is changed to a pack id that is not installed
- **THEN** the switch is refused with `pack-not-installed`

#### Scenario: Guard sees the state of the unit that writes
- **WHEN** a change of the project is started after the switch command began and before its unit of work begins
- **THEN** the switch is refused with `pack-switch-refused` naming that change

### Requirement: Pack list read
A single read SHALL return every installed pack with its versions (number, source revision, installed time and the phase kinds and gates of its manifest), the current version, and, for a given project, the holders of that project, so the UI needs one call. An empty install returns an empty list.

#### Scenario: Packs, versions and holders in one call
- **WHEN** the list is read for a project with a started change and two installed packs
- **THEN** both packs appear with their versions and the holders list names the change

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

### Requirement: Traced pack commands
Install, update, pin resolution, the list read and the pinned flows read SHALL run inside a span through the `Tracer` port (`packs.install`, `packs.update`, `packs.resolve`, `packs.list`, `packs.flows`) with the pack id as an attribute (for `packs.flows`, the number of distinct given ids as `pack.versions`), and failures MUST be logged through the `Logger` port without secrets.

#### Scenario: Install is traced
- **WHEN** a pack is installed with a recording `Tracer`
- **THEN** a span `packs.install` is recorded with the pack id attribute

#### Scenario: Pinned flows read is traced
- **WHEN** `flows` is called with two version ids and a recording `Tracer`
- **THEN** a span `packs.flows` is recorded with attribute `pack.versions` equal to 2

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
