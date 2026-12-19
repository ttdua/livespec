## MODIFIED Requirements

### Requirement: Board read
The board SHALL read through one `query` `getBoard(projectId)`. It returns every change row and every Shaping row of the project, already grouped and ordered, with their reasons, references, outcome, update times and allowed actions, and the versions it was read at. It SHALL be built from a fixed number of service reads, with no read per row. The flows of the pinned workflow pack versions SHALL come from one packs read given only the distinct pinned version ids of the project's started, open changes, so its cost MUST NOT depend on other installed packs or versions; with no started, open change it is still one call, given no id. An unknown or malformed project id SHALL give a 404 "Project not found".

#### Scenario: One and twenty rows
- **WHEN** the Changes view and then the Shapings view are rendered for a project with 1 change and 1 Shaping, and again for a project with 20 changes and 20 Shapings
- **THEN** each view makes the same number of remote requests for both projects

#### Scenario: Unknown project
- **WHEN** `getBoard` is called with an id that is not a project
- **THEN** it fails with 404 "Project not found"

#### Scenario: Packs read names only the pinned versions
- **WHEN** the board is read for a project with three started, open changes, two pinned to version `v2` and one to `v1`, one closed change pinned to `v0`, and other installed versions `v3` and `v4`
- **THEN** the board makes one packs service read, given exactly `v1` and `v2` in any order, and the phase groups follow the flow of `v2` with the phases only in `v1` merged as "Changes list groups" specifies
