## Design Summary

Issue ttdua/livespec#97 settles scope, decisions and acceptance criteria; the issue lists no open questions, so this brainstorm confirms the design against the code and the living spec.

Today `ReferenceSearch.resolve` reads one reference (`resolveReference`, one `findItem` query) and `resolveText` loops over the chips of one text (`resolveChips`), one query per chip. A chat transcript or a board of chips therefore costs one query per chip, against `30-platform.md` §1b (`query.batch` callbacks call one batch method).

Confirmed shape:

- `resolveMany(projectId, refs)`: resolves a list of references with one `references` query per reference kind present (`kind = ? and id in (…)`). Results come back in input order and carry the same `Resolution` (`current`, `changed`, `missing`) as `resolve`.
- `resolveTexts(projectId, texts)`: extracts the chips of every text and resolves them all through one `resolveMany` call. It returns, per text, the chips with their resolutions in text order.
- `resolveText` keeps its behaviour and becomes `resolveTexts` with one text.
- A new span `references.resolve-many` carries the reference count.

Living spec touched: `references-search`, requirement "Reference resolution" (resolution of one reference and of a message) and requirement "Search and resolution are traced" (span names and attributes). Both gain batch behaviour; no specified behaviour of `resolve` or `resolveText` changes. The tracing requirement lists the spans `references.search` and `references.resolve`; this change adds `references.resolve-many`, so it modifies that requirement.

## Alternatives Considered

### Alternative A: Batch only in the service, keep per-reference loop below
- **Approach**: `resolveMany` runs `Promise.all` over `resolve`.
- **Pros**: smallest diff.
- **Cons**: still one query per reference; fails the acceptance criterion.
- **Why not chosen**: it does not reduce queries.

### Alternative B: One query per kind (agreed)
- **Approach**: group references by kind, query `kind = ? and id in (…)` once per kind, map rows back to input order.
- **Pros**: at most one query per kind present (3 for 50 references of 3 kinds); same `Resolution` values; fits `query.batch`.
- **Cons**: needs a batch store query and grouping code.
- **Why not chosen**: n/a, chosen.

### Alternative C: One query for all kinds with a row-value `in`
- **Approach**: a single `(kind, item_id) in (…)` query.
- **Pros**: one query regardless of kinds.
- **Cons**: departs from the approved decision; row-value lists are harder to index and to read.
- **Why not chosen**: the issue approves one query per kind.

## Agreed Approach

Alternative B, as approved in the issue. Pure code in the `./server` entry; the root entry (browser-safe) is untouched, and the reference format, the index and the migrations do not change.

## Key Decisions

- Results keep input order and one entry per input reference, duplicates included.
- A missing item resolves as `missing` with the referenced version, exactly as `resolve` does.
- `resolveTexts` returns one result list per input text, in input order; a text without chips yields an empty list; an empty `texts` list runs no query.
- An empty `refs` list runs no query and returns an empty list.
- `resolveText` is kept as the one-text form of `resolveTexts`.

## Open Questions

None. The issue lists none; the design is confirmed.
