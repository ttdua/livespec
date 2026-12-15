## MODIFIED Requirements

### Requirement: Changes list groups
The Changes view at `/projects/<id>` SHALL list every change of the project in groups, in this order:
1. `Not started`: changes that are not started.
2. One group per phase id, holding the started, open changes whose current phase has that id. The groups SHALL follow the flow order of the pinned workflow pack versions of the project's started, open changes (the pack switch guard of `workflow-packs` keeps those pins on one pack, so their version numbers are comparable):
   - the order starts as the flow of the newest readable pinned version (highest version number among the pinned versions whose flow can be read);
   - then each older readable pinned version, newest first, is walked in its own flow order, and each phase id not yet placed SHALL be placed right after the phase that precedes it in that version's flow, or before every other phase group when it has no predecessor;
   - a phase id found in no readable pinned flow SHALL come after every other phase group, ordered by id (string code-unit order).
3. `Closed`: every merged or abandoned change.

A phase group's label SHALL be its phase id with runs of `-` and `_` read as one space, empty words dropped and the first letter of each word upper-cased, the rest kept as is (`review-1` gives `Review 1`; the bundled pack's ids give `Define`, `Plan`, `Build`, `Review` and `Ship`). Two phases of the same kind SHALL be two groups. A phase group is identified by its id, so two ids with the same label, or a phase id whose label equals `Not started` or `Closed`, are still separate groups. There SHALL be no separate group for changes without a spec delta.

#### Scenario: Groups in flow order
- **WHEN** the user opens the Changes view of a project with a not-started change, a change in `build`, a change in `define` and a merged change
- **THEN** the groups shown are `Not started (1)`, `Define (1)`, `Build (1)` and `Closed (1)` in that order

#### Scenario: A change without a spec delta stays in its phase group
- **WHEN** the user opens the Changes view and a started change with no spec delta is in phase `build`
- **THEN** it is listed in the `Build` group

#### Scenario: Two phases of one kind are two groups
- **WHEN** the user opens the Changes view of a project on a pack whose flow is `define`, `build`, `review-1`, `review-2`, `ship` (both review phases of kind `review`), with one change in `review-2` and one in `review-1`
- **THEN** the groups shown are `Review 1 (1)` and `Review 2 (1)` in that order

#### Scenario: A phase only in an older pinned version keeps its place
- **WHEN** one open change is pinned to a version with phases `define`, `build`, `audit`, `ship` and is in `audit`, and another is pinned to a newer version with phases `define`, `build`, `ship` and is in `ship`
- **THEN** the groups shown are `Audit (1)` and `Ship (1)` in that order

#### Scenario: Several phases only in an older pinned version keep their order
- **WHEN** one open change is pinned to a version with phases `define`, `build`, `audit`, `sign-off`, `ship` and is in `sign-off`, another is pinned to the same version and is in `audit`, and a third is pinned to a newer version with phases `define`, `build`, `ship` and is in `build`
- **THEN** the groups shown are `Build (1)`, `Audit (1)` and `Sign Off (1)` in that order

#### Scenario: An unreadable newest version does not set the order
- **WHEN** one open change is pinned to a version that cannot be read and is in `ship`, and another is pinned to an older readable version with phases `define`, `build`, `ship` and is in `build`
- **THEN** the groups shown are `Build (1)` and `Ship (1)` in that order

#### Scenario: A phase in no readable flow is still shown
- **WHEN** an open change is in phase `legacy` and its pinned version cannot be read, and another change is in `build`
- **THEN** the groups shown are `Build (1)` and `Legacy (1)` in that order
