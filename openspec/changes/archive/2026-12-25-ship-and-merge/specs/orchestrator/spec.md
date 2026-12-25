## MODIFIED Requirements

### Requirement: Limits of the issue label
Bringing the label in line with a link MUST remove only a label the application added itself, and MUST NOT touch the issue when the change is closed or unknown. The clean-up after an abandon, which removes the change's label whoever added it, is specified by `ship-and-merge` and is not limited by this requirement. A failing forge call SHALL be retried and MUST NOT undo the routing. Removing the label of an issue the forge does not know SHALL count as done.

#### Scenario: Closed change is left alone
- **WHEN** a message attached to `per-ip-cap` with issues `[12]` is redirected to `reply` after the change was merged, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Label that was there before stays
- **WHEN** issue 12 already has the label `livespec:per-ip-cap`, a message is attached to that change with issues `[12]` and later redirected to `reply`, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Stop after the label was written
- **WHEN** the process stops after the label was added and before the effect was marked done, the effect runs again, and the message is then redirected to `reply`
- **THEN** issue 12 does not have the label

#### Scenario: Unavailable forge does not undo the attach
- **WHEN** the forge is unavailable and a message is routed `attach` with issues `[12]`
- **THEN** the message is attached, the link is stored and the label effect is due again
