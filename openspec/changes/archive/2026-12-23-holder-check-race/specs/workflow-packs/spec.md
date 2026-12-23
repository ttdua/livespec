## MODIFIED Requirements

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
