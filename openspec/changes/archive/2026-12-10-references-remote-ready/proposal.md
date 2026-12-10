## Why

`ReferenceSearch.resolve` reads one reference and `resolveText` runs one query per chip, so a chat transcript or a board of chips costs one query per chip. The remote functions rules (`30-platform.md` §1b) require `query.batch` callbacks to call one batch method of the service. The `ui-chat` screens need that batch method, so the gap closes before they start.

## What Changes

**Batch resolution**
- From: one query per reference or per chip.
- To: `resolveMany(projectId, refs)` runs one `kind = ? and id in (…)` query per reference kind present and returns results in input order with the same `Resolution` as `resolve`.
- Reason: a fixed number of queries per screen, whatever the number of chips.
- Impact: non-breaking addition.

**Batch message resolution**
- From: `resolveText(projectId, text)` loops over the chips of one text.
- To: `resolveTexts(projectId, texts)` resolves the chips of every text through one `resolveMany` call; `resolveText` is `resolveTexts` with one text and keeps its behaviour.
- Impact: non-breaking.

**Tracing**
- A new span `references.resolve-many` carries the reference count.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `references-search`: requirements "Reference resolution" (batch resolution of references and of messages) and "Search and resolution are traced" (new span `references.resolve-many`).

## Impact

- `packages/references/src/server/` (`resolve.ts`, `reference-search.ts`, `index.ts`), `packages/references/src/store/search-queries.ts` (batch item query) and their tests.
- No change to the reference format, the index, the migrations or the root (browser-safe) entry.
- Provides `resolveMany` and `resolveTexts` to the `query.batch` remote functions of `ui-chat`.
