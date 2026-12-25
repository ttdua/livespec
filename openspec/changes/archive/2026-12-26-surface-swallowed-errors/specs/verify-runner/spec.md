## ADDED Requirements

### Requirement: Lost Verify output is logged
When the output of a command can no longer be read, the output read so far SHALL be kept, the outcome SHALL NOT change, and a warning SHALL be logged. An output listener that throws MUST NOT affect the run and SHALL be logged once per run. An output event that cannot be built SHALL be logged as a warning with the run id. These logs MUST NOT hold output of the command.

#### Scenario: Output stream breaks
- **WHEN** reading the output fails after the first chunk and the command exits 0
- **THEN** the outcome is `green`, the tail holds the first chunk, and one warning without output is logged

#### Scenario: Throwing output listener
- **WHEN** the output listener throws on each of three chunks
- **THEN** the outcome does not change and one warning is logged

#### Scenario: Failed output event
- **WHEN** building one `verify.output` event throws
- **THEN** one warning has the run id, and the run finishes

## MODIFIED Requirements

### Requirement: Dependency links in the base worktree
Before a base run, the runner SHALL link each of `node_modules`, `.venv` and `vendor` at the root of the change worktree, when it exists there and is absent from the temporary worktree. A folder that cannot be checked for another reason than being absent MUST end the run as `cannot-run` with reason `spawn-error`. Removing the temporary worktree MUST NOT remove the contents of the linked folders. A workspace package that `node_modules` links back into the repository resolves to the change worktree's source; this limit is accepted until a project setup command exists.

#### Scenario: Dependencies are linked, not moved
- **WHEN** the change worktree has `node_modules/pkg/index.js`, and a base run of `test -f node_modules/pkg/index.js` finishes
- **THEN** the outcome is `green`, and `node_modules/pkg/index.js` still exists in the change worktree

#### Scenario: Dependency folder that cannot be checked
- **WHEN** the change worktree cannot be entered for lack of permission and a base run is started
- **THEN** the run ends as `cannot-run` with reason `spawn-error`, a warning with the run id is logged, and the command never runs
