## 1. Routing targets use the shared parser

Blocked by: none

- [x] 1.1 `parseTarget` in `packages/orchestrator/src/domain/target.ts` narrows `parseReference`; its test covers a version above the safe integer range

## 2. Prefilled chips carry the shown version

Blocked by: none

- [x] 2.1 Two journeys that open the chat from a Shaping and a change dialog, seen failing on `changed`
- [x] 2.2 `shapings.get` returns `referenceVersion`
- [x] 2.3 The change and Shaping dialog items set `itemVersion`
- [x] 2.4 `referenceOf` uses the given version for every kind
- [x] 2.5 The two journeys pass and are recorded

## 3. Search in `Add to Shaping…`

Blocked by: none

- [x] 3.1 `redirectSearchText`, `shapingChoices` and `redirectEmptyText` in `features/chat/domain/redirect.ts`
- [x] 3.2 Three journeys and two technical checks, written first and seen failing where the behaviour is new
- [x] 3.3 The hook and `RedirectMenu.svelte` show the search box, the results and the search states
- [x] 3.4 The journeys and checks are recorded; the existing redirect journeys still replay

## 4. Shapings in the `@` picker and the full check

Blocked by: 1, 2, 3

- [ ] 4.1 A journey that chooses a Shaping with `@sh:`, recorded
- [ ] 4.2 `task check` and both browser test groups pass
