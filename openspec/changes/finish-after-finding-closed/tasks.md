## 1. Units: status and finish of an open round

Blocked by: none

- [ ] 1.1 Keep a unit with an open round from `done` ("Derived unit status", design D1)
- [ ] 1.2 Carry the review facts in `UnitState` (design D2)
- [ ] 1.3 Accept a finish without a new commit when nothing is left to fix ("Clean worktree and unit trailer", design D3)
- [ ] 1.4 Cover the worktree cleanup and the green last round with tests ("Worktree of a unit being fixed", design D4)
- [ ] 1.5 Update the derived unit states in `docs/design/workbench/10-user-and-web-ui.md`

## 2. Fix loop: task without anything left to fix

Blocked by: none

- [ ] 2.1 Read the findings to fix and whether any finding keeps the unit from done in one call (design D5)
- [ ] 2.2 State in the implementer task that nothing is left to fix ("Implementer task")
- [ ] 2.3 Cover the dispatch of a halted build whose finding was closed ("Finishing a round")

## 3. Whole flow through the app

Blocked by: 1, 2

- [ ] 3.1 Cover a finding closed during the round, with and without a commit, and after a halt, in `tests/web/composition/fix-loop.test.ts`
- [ ] 3.2 Run the full gate `task check`
