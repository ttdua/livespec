## Context

`resolveReference` calls `findItem` (one query) and `resolveChips` loops over `extractChips(text)` calling it per chip. `ReferenceSearch` wraps each call in a `Tracer` span. The index table `reference_items` is keyed by project, kind and item id.

## Goals / Non-Goals

**Goals:**
- At most one item query per reference kind present, whatever the number of references or texts.
- Each result equals `resolve` for the same reference.

**Non-Goals:**
- Chat widgets and chips (`ui-chat`), reference format and index changes.

## Decisions

- **Single resolution path.** A store function `findItems(db, projectId, kind, ids)` runs `kind = ? and item_id in (…)` for the distinct ids of one kind. `resolveReference` and the batch path share one row-to-`Resolution` mapping, so `resolve` and `resolveMany` cannot diverge. `resolveReference` is `resolveReferences` with one reference (one query, as before).
- **Grouping.** `resolveReferences` groups references by kind, deduplicates ids, runs the per-kind queries concurrently, and maps results back by input position (duplicates each get a result). Empty input runs no query.
- **Texts.** `resolveChipsOf(texts)` extracts chips per text, flattens the references, calls `resolveReferences` once, then splits results back per text in chip order. `resolveChips` (one text) is `resolveChipsOf([text])[0]`.
- **Spans.** `resolveMany` and `resolveTexts` run in one span `references.resolve-many` with `project.id` and `reference.count` (the number of references, chips included). `resolve` and `resolveText` keep span `references.resolve`; `resolveText` calls the internal `resolveChips` inside its own `references.resolve` span (never the public `resolveTexts`), so one call records one span. `findItem` is deleted once nothing calls it. Grouping and deduplication live in a small pure function separate from the query code.
- **Public contract.** `ReferenceSearch` gains `resolveMany` and `resolveTexts` for `ui-chat`; shapes are in plan.md Contracts.

## Risks / Trade-offs

- [SQLite bound-variable limit on very large `in` lists] → the limit is 32 766 in the bundled SQLite; a batch is bounded by one screen, so no chunking now; revisit if a caller passes more.
- [Per-kind queries run concurrently on one connection] → the dialect serialises them; the guarantee is the query count, not parallelism.
