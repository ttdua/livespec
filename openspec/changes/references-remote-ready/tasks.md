## 1. Batch store query and resolution

Blocked by: none

- [x] 1.1 Add `findItems` (one `kind = ? and item_id in (…)` query) to `store/search-queries.ts` and share the row-to-`Resolution` mapping.
- [x] 1.2 Add `resolveReferences` (group by kind, dedupe, input order, no query when empty) and rebuild `resolveReference` on it.
- [x] 1.3 Add `resolveChipsOf` for many texts through one `resolveReferences` call and rebuild `resolveChips` on it.

## 2. Service API and tracing

Blocked by: 1

- [ ] 2.1 Add `resolveMany` and `resolveTexts` to `ReferenceSearch` with span `references.resolve-many` (`project.id`, `reference.count`).
- [ ] 2.2 Keep `resolve` and `resolveText` behaviour and spans; export the new types from `server/index.ts` if any.
- [ ] 2.3 Run `bun run check`.
