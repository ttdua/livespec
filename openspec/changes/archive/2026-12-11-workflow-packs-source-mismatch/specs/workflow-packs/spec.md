## ADDED Requirements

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
