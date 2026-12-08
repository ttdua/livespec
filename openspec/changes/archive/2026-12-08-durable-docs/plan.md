# Durable Docs Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`durable-docs`, `composition-root`) and `design.md`.

**Goal:** Durable docs as versioned records in SQLite, with per-change draft deltas, validation, deterministic rendering to `specs/` files, spec locks (`lock` / `detect`) and apply on merge.

**Architecture:** New package `@livespec/durable-docs` (module `workflow-core`): a pure `domain/` (records, decoders, `applyDelta`, `validate`, `render`, lock rules, conflicts), ports (`DocsRepository`/`DocsTx`, `SpecConcurrencySource`), a Kysely repository on `@livespec/store` plus an in-memory fake that share one contract suite, and a `DurableDocs` service that owns the rules. The composition root migrates module `docs` and binds the service.

**Tech Stack:** Bun 1.4 (`bun:test`), TypeScript strict, Kysely 0.29.9 on `bun:sqlite` via `@livespec/store` (`transact`, `ModuleMigrations`, `createTestStore`), `@livespec/contracts` (ids, `Result`, `Clock`, `IdGenerator`, `Logger`, `Tracer`, `doc.version-created`), `@livespec/di` (app only). No new third-party dependency.

## Global Constraints

- Bun only; exact versions; workspace deps `"workspace:*"`; `"license": "SEE LICENSE IN LICENSE.md"` in the new `package.json`.
- `@livespec/durable-docs` must not import `@livespec/di` (`tests/repo/di-guard.test.ts`) nor read `process.env`/`Bun.env`/argv (`tests/repo/config-env.test.ts`).
- `domain/` imports only `@livespec/contracts` types and its own files: no Kysely, no `Date.now()`, no `Math.random()`, no `localeCompare`, no `Intl`.
- Fallible service operations return `Result<T, DomainError<DocsErrorCode>>`; never throw for expected refusals. A stored row that fails to decode is a defect and throws.
- Every write op (delta write with its locks, apply, discard) runs in one `DocsRepository.transaction`.
- Rendered bytes: UTF-8, LF only, exactly one trailing `\n` per file, files sorted by path; text ordering by code point (`compareCodePoints`), never locale.
- Migration name exactly `202612080100_docs_create_tables`, module `docs`. It must sort after every module migration already on `main`; it was renamed from `202612070200_…` when `main` gained `202612080000_projects_create_tables`.
- Lock refusal message exactly `spec item locked by <changeId>`; `details: { holder: <changeId>, itemId, key }`.
- Every task ends with `bun run check` green for the touched packages; TDD (failing test first); skills `coding-standards`, `ddd-standards`.

## Review Focus

1. A requirement text containing `shall` (lower case) or `SHALLOW` → must still fail the SHALL/MUST rule (whole upper-case word). Test in Task 2 (`normative word must be whole upper-case`).
2. A decision title with only punctuation or non-ASCII (`"Ünïcode — ✓"`) → slug falls back or strips to a stable value, never an empty segment. Test in Task 3 (`slug of non-ascii title`).
3. A capability removal in a delta that already holds a change or add op on one of its requirements → those ops are dropped; apply writes exactly one removed version per living requirement. Test in Task 6 (`capability removal overrides own requirement op`).
4. Two concurrent `writeDelta` calls for the same item from different changes in `lock` mode (both awaited together) → exactly one succeeds. Test in Task 6 (`concurrent writes take the lock once`).
5. Text fields with trailing spaces, trailing blank lines or CRLF → rendering trims trailing whitespace per block and normalises line endings, so a re-render after an apply is byte-identical. Test in Task 3 (`trailing whitespace is normalised`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `DocKind` | new | `"capability" \| "requirement" \| "product" \| "constraints" \| "glossary-term" \| "decision"` | yes |
| `Scenario` | new | `{ readonly name: string; readonly when: readonly string[]; readonly then: readonly string[] }` | yes |
| `CapabilityContent` | new | `{ readonly name: string; readonly purpose: string; readonly paths: readonly string[] }` (`name` matches `^[a-z0-9]+(-[a-z0-9]+)*$`) | yes |
| `RequirementContent` | new | `{ readonly capabilityId: DocId; readonly name: string; readonly text: string; readonly position: number; readonly scenarios: readonly Scenario[] }` | yes |
| `TextDocContent` | new | `{ readonly text: string }` (product, constraints) | yes |
| `GlossaryTermContent` | new | `{ readonly term: string; readonly definition: string }` | yes |
| `DecisionContent` | new | `{ readonly number: number; readonly title: string; readonly body: string; readonly status: "accepted" \| "superseded"; readonly supersededBy: DocId \| null }` (successor by id; rendered as its number) | yes |
| `ContentOf<K>` | new | maps each `DocKind` to its content (`product`/`constraints` → `TextDocContent`) | yes |
| `DocItem` | new | `{ [K in DocKind]: { readonly id: DocId; readonly kind: K; readonly version: number; readonly content: ContentOf<K> } }[DocKind]`; `version` 0 = pending add in a preview | yes |
| `WriteContent<K>` | new | content accepted from callers: requirement without `position`; decision without `number`; others as `ContentOf<K>` | yes |
| `StoredContent<K>` | new | content stored on an op: requirement with `position` (add: max over living and this change's pending + 1; change: copied from the living item); decision: on change the living `number` is copied, on add no `number`; others as `ContentOf<K>` | yes |
| `RequirementBase` | new | `{ readonly itemId: DocId; readonly version: number }` | yes |
| `DeltaOp` | new | `{ readonly changeId: ChangeId; readonly projectId: ProjectId; readonly itemId: DocId; readonly kind: DocKind; readonly op: "add" \| "change" \| "remove"; readonly baseVersion: number \| null; readonly content: StoredContent<DocKind> \| null; readonly requirementBases: readonly RequirementBase[] \| null; readonly seq: number }` (`content` null iff remove; `baseVersion` null iff add; `requirementBases` non-null iff capability remove) | yes |
| `DeltaWrite` | new | `{ projectId: ProjectId; changeId: ChangeId } & ({ op: "add"; kind: DocKind; content: unknown } \| { op: "change"; itemId: DocId; content: unknown } \| { op: "remove"; itemId: DocId })` | yes |
| `ItemVersion` | new | `{ readonly itemId: DocId; readonly kind: DocKind; readonly version: number; readonly content: ContentOf<DocKind>; readonly removed: boolean; readonly changeId: ChangeId; readonly createdAt: Date }` | yes |
| `SpecConcurrency` | new | `"lock" \| "detect"` | yes |
| `SpecLock` | new | `{ readonly projectId: ProjectId; readonly key: string; readonly scope: "item" \| "capability"; readonly capabilityId: DocId \| null; readonly changeId: ChangeId }`; `key` = item id, or `"product"` / `"constraints"`; `capabilityId` set for requirement and capability locks | yes |
| `Conflict` | new | `{ readonly itemId: DocId; readonly kind: DocKind; readonly baseVersion: number; readonly currentVersion: number }` | yes |
| `ValidationCode` | new | `"missing-normative-word" \| "no-scenario" \| "scenario-missing-when" \| "scenario-missing-then" \| "duplicate-requirement" \| "empty-name" \| "duplicate-capability" \| "duplicate-term" \| "empty-definition" \| "duplicate-decision-number" \| "missing-successor" \| "duplicate-singleton" \| "orphan-requirement"` | yes |
| `ValidationIssue` | new | `{ readonly code: ValidationCode; readonly severity: "error"; readonly path: string; readonly itemId: DocId; readonly message: string }` | yes |
| `RenderedFile` | new | `{ readonly path: string; readonly content: string }` | yes |
| `DocsErrorCode` | new | `"invalid-op" \| "spec-locked" \| "spec-conflict" \| "invalid-docs" \| "not-found"` | yes |
| `ApplyResult` | new | `{ readonly versions: readonly { itemId: DocId; version: number }[]; readonly events: readonly EventOf<"doc.version-created">[] }` | yes |
| `DurableDocs` (service) | new | `living(p: ProjectId): Promise<readonly DocItem[]>`; `preview(p, c: ChangeId): Promise<readonly DocItem[]>`; `history(p, itemId: DocId): Async<readonly ItemVersion[], "not-found">` (not-found for an unknown item or another project's item); `delta(c): Promise<readonly DeltaOp[]>`; `locks(p): Promise<readonly SpecLock[]>`; `validate(p, c?): Promise<readonly ValidationIssue[]>`; `render(p, c?): Promise<readonly RenderedFile[]>`; `conflicts(p, c): Promise<readonly Conflict[]>`; `writeDelta(w: DeltaWrite): Async<{ itemId: DocId }, "invalid-op" \| "spec-locked">`; `applyOnMerge(p, c): Async<ApplyResult, "spec-conflict" \| "invalid-docs">` (error `details`: `{ conflicts }` or `{ issues }`; an empty delta still clears locks); `discard(p, c): Promise<void>` | yes |
| `createDurableDocs` | new | `(deps: { repo: DocsRepository; concurrency: SpecConcurrencySource; clock: Clock; ids: IdGenerator; logger: Logger; tracer: Tracer }) => DurableDocs` | yes |
| port `DocsRepository` | new | `transaction<T>(work: (tx: DocsTx) => Promise<T>): Promise<T>` (atomic; rejected `work` rolls back) | yes |
| port `DocsTx` | new | `living(p): Promise<readonly DocItem[]>`; `history(p, itemId): Promise<readonly ItemVersion[]>` (version order; `[]` for another project's item); `ops(c): Promise<readonly DeltaOp[]>` (seq order); `putOp(op: DeltaOp): Promise<void>` (upsert by change+item); `deleteOp(c, itemId): Promise<void>`; `locks(p): Promise<readonly SpecLock[]>`; `addLock(l: SpecLock): Promise<void>` (no-op if same row exists); `insertVersion(p, v: ItemVersion): Promise<void>` (creates the `docs_items` row at version 1); `clearChange(c): Promise<void>` (ops and locks) | yes |
| port `SpecConcurrencySource` | new | `mode(p: ProjectId): Promise<SpecConcurrency>`; `fixedSpecConcurrency(mode): SpecConcurrencySource` | yes |
| domain functions | new | `decodeWrite(kind, raw: unknown): Result<WriteContent<K>, DomainError<"invalid-op">>`; `applyDelta(living: readonly DocItem[], ops: readonly DeltaOp[]): readonly DocItem[]`; `validate(docs): readonly ValidationIssue[]`; `render(docs): readonly RenderedFile[]`; `slugify(title): string`; `compareCodePoints(a, b): number`; `locksFor(op: DeltaOp, living: readonly DocItem[]): readonly Omit<SpecLock, "changeId">[]` (capability of a requirement from `op.content.capabilityId`, or from the living item for a remove); `lockHolder(held: readonly SpecLock[], wanted: readonly Omit<SpecLock, "changeId">[], changeId: ChangeId): ChangeId \| undefined`; `findConflicts(ops: readonly DeltaOp[], current: CurrentVersions): readonly Conflict[]` with `CurrentVersions = { version(itemId): number \| undefined (latest, removed included); requirementsOf(capabilityId): readonly RequirementBase[] (living) }` | yes |
| `docsMigrations` / `DocsTables` | new | `ModuleMigrations { module: "docs", migrations: { "202612080100_docs_create_tables": … } }`; `DocsTables = { docs_items; docs_versions; docs_delta_ops; docs_locks }` | yes |
| SQL tables | new | `docs_items (id text pk, project_id text not null, kind text not null check (kind in (…6 kinds)), created_at integer not null)`; `docs_versions (item_id text not null references docs_items(id), version integer not null check (version >= 1), content text not null, removed integer not null check (removed in (0,1)), change_id text not null, created_at integer not null, primary key (item_id, version))`; `docs_delta_ops (change_id text not null, item_id text not null, project_id text not null, kind text not null, op text not null check (op in ('add','change','remove')), base_version integer, content text, requirement_bases text, seq integer not null, primary key (change_id, item_id))`; `docs_locks (project_id text not null, lock_key text not null, scope text not null check (scope in ('item','capability')), capability_id text, change_id text not null, primary key (project_id, lock_key, scope))`; index `docs_items(project_id)` | no |
| `createDocsRepository` | new | `<DB extends OutboxTables & DocsTables>(db: Kysely<DB>, clock: Clock) => DocsRepository` | yes |
| `@livespec/durable-docs/testing` | new | `InMemoryDocsRepository` (with `failVersionInsertFor(itemId: DocId): void`), `fixedSpecConcurrency`, `recordingLogger()`, builders `capability()`, `requirement()`, `term()`, `decision()`; the contract suite `docsRepositoryContract(make)` lives in `packages/durable-docs/test/repository-contract.ts` (not exported; forge precedent) | yes |
| `DurableDocsToken` / `AppDatabase` | new / modified | `token<DurableDocs>("DurableDocs")`; `AppDatabase = OutboxTables & ForgeTables & DocsTables` | no |
| Rendered file formats | new | see below | yes |
| `decodeStored` | new (apply deviation, internal) | `(kind, raw: unknown) => Result<StoredContent<K>, DomainError<"invalid-op">>` — needed by the SQLite codec to decode stored op content (position/number) | no |
| `WantedLock` | new (apply deviation, internal) | `Omit<SpecLock, "changeId">` alias used by `locksFor`/`lockHolder` | no |
| `WriteOutcome` | new (apply deviation, internal) | result of `writeDelta`'s transaction carrying the item id and refusal, so the service logs after commit | no |

**Rendered file formats** (normative; `⏎` = `\n`; blocks separated by one blank line; each text block is CRLF→LF, `trimEnd()`ed; each file ends with one `\n`):

- An empty text block is omitted together with its separating blank line (so `## Purpose⏎⏎## Requirements⏎` for an empty purpose).

- `specs/<name>/spec.md`: if `paths` non-empty, `---⏎paths: <JSON.stringify(paths)>⏎---⏎⏎`; then `# <name> Specification⏎⏎## Purpose⏎⏎<purpose>⏎⏎## Requirements⏎`; per requirement (position, then id): `⏎### Requirement: <name>⏎<text>⏎`; per scenario: `⏎#### Scenario: <name>⏎` + one `- **WHEN** <line>⏎` per when line + one `- **THEN** <line>⏎` per then line.
- `specs/product.md`, `specs/constraints.md`: `<text>⏎`.
- `specs/glossary.md` (only if ≥1 term): `# Glossary⏎⏎` + `- **<term>**: <definition>⏎` per term in code-point order of `term`.
- `specs/decisions/<NNNN>-<slug>.md`: `---⏎status: <status>⏎` + (`superseded_by: <successor number>⏎` if superseded) + `---⏎⏎# <title>⏎⏎<body>⏎`. `slugify`: lower-case, each run outside `[a-z0-9]` → `-`, trim `-`, empty → `decision`.

---

## Task 1: Package scaffold and domain model — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/durable-docs/package.json`, `packages/durable-docs/README.md`, `src/index.ts`, `src/testing.ts`, `src/domain/records.ts`, `src/domain/text.ts`, `src/domain/decode.ts`, `src/domain/decode.test.ts`, `src/domain/apply-delta.ts`, `src/domain/apply-delta.test.ts`, `src/domain/builders.ts`
- Modify: `bun.lock`

**Interfaces:** Produces `DocKind`, contents, `DocItem`, `DeltaOp`, `WriteContent`, `StoredContent`, `RequirementBase`, `DocsErrorCode`, `decodeWrite`, `applyDelta`, `compareCodePoints`, `normaliseText` (CRLF→LF, `trimEnd`), builders.

- [ ] **Step 1:** Copy `packages/sample` to `packages/durable-docs`; set name, exports `.`/`./testing`, deps `@livespec/contracts`, `@livespec/store` (`workspace:*`), `kysely` `0.29.9`; `bun install`.
- [ ] **Step 2:** Failing tests in `decode.test.ts`: `decodeWrite("requirement", { capabilityId: "doc-1", name: "Per-IP cap", text: "The API SHALL cap.", scenarios: [] })` ok; `decodeWrite("capability", { name: "Rate_Limit", purpose: "", paths: [] })` → `invalid-op`; wrong field type (`paths: "x"`) → `invalid-op`; unknown kind → `invalid-op`; decision with `status: "draft"` → `invalid-op`; requirement name or a WHEN line containing `\n` → `invalid-op`; text fields come back CRLF→LF.
- [ ] **Step 3:** Implement `records.ts` types and `decode.ts` hand-written decoders (no dependency); run tests → PASS.
- [ ] **Step 4:** Failing tests in `apply-delta.test.ts`: add appears with version 0; change replaces content and keeps version; remove drops item; removing a capability drops its living and pending requirements (`Requirements go with their capability`, domain part); requirements keep the stored `position`; added decisions numbered `max + 1` in `seq` order (`Pending decision gets its merge number`); a living decision superseded by a pending decision's id keeps its number and `supersededBy` points at that id; a decision `change` op whose stored content lacks `number` is a defect (throws); input order of `living` does not change output order (sorted by kind, then id).
- [ ] **Step 5:** Implement `applyDelta`, `compareCodePoints`, builders; tests PASS; `bun run check`; commit `feat(durable-docs): add domain records, decoders and applyDelta`.

## Task 2: Validator — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:** Create `packages/durable-docs/src/domain/validate.ts`, `src/domain/validate.test.ts`, `src/domain/paths.ts` (rendered path per item, shared with Task 3)

**Interfaces:** Consumes `DocItem`, builders. Produces `validate`, `ValidationIssue`, `ValidationCode`, `pathOf(item, docs): string`.

- [ ] **Step 1:** Failing tests, one per scenario of "Requirement validation" and "Name and reference validation": `no-scenario` for a requirement with `scenarios: []` (path `specs/rate-limit/spec.md`); `missing-normative-word` for `"The API caps requests."`; `normative word must be whole upper-case` (`"shall"`, `"SHALLOW"` fail; `"MUST."` passes); `scenario-missing-when` / `scenario-missing-then`; `duplicate-requirement` naming the capability; `empty-definition` for `Unit`; `duplicate-term` for `Cap`/`cap`; `missing-successor` for decision 2 superseded with `supersededBy` null or an unknown id; `duplicate-singleton` for two product items; `orphan-requirement` for a requirement whose `capabilityId` is not a capability; `duplicate-capability`; `duplicate-decision-number`; `empty-name`; valid docs → `[]`; output sorted by path, then code, then item id.
- [ ] **Step 2:** Implement `validate` (normative regex `/\b(SHALL|MUST)\b/`) and `pathOf`; tests PASS; `bun run check`; commit `feat(durable-docs): add doc validator`.

## Task 3: Deterministic renderer — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:** Create `packages/durable-docs/src/domain/render.ts`, `src/domain/render.test.ts`, `src/domain/slug.ts`, `src/domain/fixtures/rate-limit.spec.md`, `src/domain/fixtures/0002-use-sqlite-not-files.md`

**Interfaces:** Consumes `DocItem`, `normaliseText`, `compareCodePoints`. Produces `render`, `RenderedFile`, `slugify`. Follows "Rendered file formats".

- [ ] **Step 1:** Write the two fixtures exactly per the formats (rate-limit: paths `["src/limits/**"]`, purpose `Caps requests.`, requirement `Per-IP cap` with scenario `rejects 101st request`, one WHEN, one THEN; decision 2 `Use SQLite, not files!` superseded by 5).
- [ ] **Step 2:** Failing tests: `Capability spec layout` (byte-equal to fixture); `Decision file layout`; `slug of non-ascii title` (`"Ünïcode — ✓"` → `n-code`, `"!!!"` → `decision`); glossary sorted (`Unit`, `Cap`, `Ändern` → `Cap`, `Unit`, `Ändern`); `Rendering twice gives identical bytes`; shuffled input order → identical output; `CRLF input is normalised` (product `"a\r\nb\r\n\r\n"` → `"a\nb\n"`); `trailing whitespace is normalised`; files sorted by path; no glossary file when no term; no front matter when `paths` empty.
- [ ] **Step 3:** Implement `render` and `slugify`; tests PASS; `bun run check`; commit `feat(durable-docs): add deterministic renderer`.

## Task 4: Lock rules and conflict detection — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:** Create `packages/durable-docs/src/domain/locks.ts`, `src/domain/locks.test.ts`, `src/domain/conflicts.ts`, `src/domain/conflicts.test.ts`

**Interfaces:** Consumes `DeltaOp`, `DocItem`. Produces `locksFor`, `lockHolder`, `findConflicts`, `CurrentVersions`, `SpecLock`, `Conflict`.

- [ ] **Step 1:** Failing tests for `locksFor` per design D7 table: requirement op → `{ key: reqId, scope: "item", capabilityId }` (capability from `op.content.capabilityId` for add/change, from the living item for remove); capability change of purpose/paths only → `{ key: capId, scope: "item" }`; capability rename (name differs from living) or remove → `{ key: capId, scope: "capability" }`; capability add → item key; product/constraints add or change → `{ key: "product" | "constraints", scope: "item" }`; term, decision → item key.
- [ ] **Step 2:** Failing tests for `lockHolder`: same key other change → holder; own lock → `undefined`; `capability` scope on cap X vs held item lock with `capabilityId` X (header or requirement, incl. a pending requirement) → holder, and the reverse; two different requirements → `undefined`.
- [ ] **Step 3:** Failing tests for `findConflicts`: base 1, current 2 → conflict; equal → none; item whose latest version is removed (version 2) with base 1 → conflict `{ baseVersion: 1, currentVersion: 2 }`; adds never conflict; capability remove with `requirementBases [{r1, 1}]` and living requirements `r1@2`, `r2@1` → conflicts `r1 (1→2)` and `r2 (0→1)`.
- [ ] **Step 4:** Implement; tests PASS; `bun run check`; commit `feat(durable-docs): add lock rules and conflict detection`.

## Task 5: Repository port, SQLite adapter and in-memory fake — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/durable-docs/src/ports.ts`, `src/store/schema.ts`, `src/store/docs-repository.ts`, `src/store/codec.ts`, `packages/durable-docs/test/repository-contract.ts`, `src/store/docs-repository.test.ts`, `src/store/in-memory-repository.ts`, `src/store/in-memory-repository.test.ts`, `src/store/migration.test.ts`
- Modify: `src/testing.ts`, `src/index.ts`

**Interfaces:** Consumes records. Produces `DocsRepository`, `DocsTx`, `SpecConcurrencySource`, `fixedSpecConcurrency`, `docsMigrations`, `DocsTables`, `createDocsRepository`, `InMemoryDocsRepository`, `docsRepositoryContract`.

- [ ] **Step 1:** Write `docsRepositoryContract(make: () => Promise<{ repo: DocsRepository; failVersionInsertFor(itemId: DocId): Promise<void> } & AsyncDisposable>)` in `test/repository-contract.ts`: `history(p, id)` of another project's item → `[]`; `requirementBases` and lock `capabilityId` round-trip; insert versions 1 and 2 then `history` returns both in order and `living` returns version 2 (`History keeps old versions`, storage part); removed latest version leaves `living`; `putOp` twice for the same change+item keeps one row; `ops` in `seq` order; `addLock` idempotent; `clearChange` removes ops and locks of that change only; a rejected `transaction` leaves no writes; `failVersionInsertFor` makes the second `insertVersion` reject and the whole transaction roll back (`Failed apply rolls back`); dates round-trip as `Date`.
- [ ] **Step 2:** Run the suite against the in-memory fake (`in-memory-repository.test.ts`) → FAIL; implement `InMemoryDocsRepository` (transactions serialised on a promise chain, work on a structured copy, commit on success) → PASS.
- [ ] **Step 3:** Write `migration.test.ts`: `createTestStore` with `[forgeMigrations]`, then `migrateToLatest(db, [storeMigrations, forgeMigrations, docsMigrations])` → the four `docs_` tables exist, `forge_connections` unchanged (`Migration applies after earlier modules`). Add `@livespec/forge` as devDependency for this test only.
- [ ] **Step 4:** Implement `schema.ts` per the SQL contract; `codec.ts` (canonical JSON: keys sorted recursively; decoding reuses Task 1 decoders and throws on failure); `createDocsRepository` with every method through `uow.trx` from `transact` (never the outer `db` inside a unit; narrow `Kysely<DB>` to `Kysely<DocsTables & OutboxTables>` once, as forge does); SQLite harness `failVersionInsertFor` creates trigger `docs_test_fail` (`before insert on docs_versions when NEW.item_id = <id> begin select raise(abort, 'injected'); end`).
- [ ] **Step 5:** Run the suite against SQLite (`docs-repository.test.ts`) → PASS (`Repositories behave the same`, storage part); `bun run check`; commit `feat(durable-docs): add docs repository, migration and in-memory fake`.

## Task 6: DurableDocs service — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3, Task 4, Task 5

**Files:**
- Create: `packages/durable-docs/src/services/durable-docs.ts`, `src/services/write-delta.ts` (orchestration only), `src/services/checks.ts` (decode, existence, capability and singleton checks), `src/services/merge-op.ts` (D3 op merge), `src/services/cascade.ts` (D10b), `src/services/apply.ts`, `src/services/harness.ts`, `src/services/records.test.ts`, `src/services/write-delta.test.ts`, `src/services/locks.test.ts`, `src/services/detect.test.ts`, `src/services/apply.test.ts`
- Modify: `src/index.ts`, `src/testing.ts`

**Interfaces:** Consumes everything above. Produces `DurableDocs`, `createDurableDocs`, `ApplyResult`.

- [ ] **Step 1:** `harness.ts`: `forEachRepository(fn)` runs a `describe` per repository (in-memory, SQLite via `createTestStore`), building the service with `ManualClock`, `SequentialIdGenerator`, `noopLogger` / `recordingLogger` (from this package's `testing.ts`), `noopTracer` and a mutable `fixedSpecConcurrency`; helpers `seed(project, items)` (write + apply as change `seed`).
- [ ] **Step 2:** Failing `records.test.ts`: `Living docs list every kind`; `Rename keeps the item id`; `History keeps old versions`; `Removed item leaves the living docs`; `Requirements go with their capability` (incl. `specs/rate-limit/spec.md` no longer rendered); `history` of an unknown id → `not-found`.
- [ ] **Step 3:** Failing `write-delta.test.ts`: `Base version recorded`; `Second write keeps the base version` (detect); `Removing an own addition drops it`; `Decision removal refused`; `Change of a missing item refused`; `Second product add refused`; `Invalid draft is accepted`; requirement whose capability is removed in the delta → `invalid-op`; `capability removal overrides own requirement op` (own change and add ops on its requirements are dropped, `requirementBases` recorded); change after own remove → `invalid-op`; remove of a requirement whose capability the delta removes → `invalid-op`; removing an own-added capability drops the change's own ops on its requirements; a requirement `change` keeps its living `position`; changing decision 2 to superseded keeps `number` 2 on the op; second product add in the same change → `invalid-op`; a change op that alters `capabilityId` → `invalid-op`; requirement name with a line break → `invalid-op`.
- [ ] **Step 4:** Failing `locks.test.ts` (lock mode): `Second change refused with the holder named` (message `spec item locked by add-cache`, `details.holder`); `Refused write changes nothing`; `Lock outlives a dropped operation`; `Lock released after discard`; `Lock released after merge` (B's base version = A's new version); `Different requirements do not conflict`; `Capability rename blocked by a requirement lock`; `Requirement write blocked by a capability lock`; `Rename blocked by a pending requirement add`; `Concurrent product adds conflict`; `concurrent writes take the lock once` (`Promise.all` of two writes); invalid-op is reported before spec-locked for an invalid write on a locked item.
- [ ] **Step 5:** Failing `detect.test.ts`: `Moved base version is reported`; `No conflict when nothing moved`; `Removed item is reported`; `Detect mode takes no lock`; `Second product add fails on apply in detect mode`; `Requirement added since the removal conflicts`.
- [ ] **Step 6:** Failing `apply.test.ts`: `Merge produces new versions` (events: type `doc.version-created`, payload `{ docId, version }`, `projectId`, `occurredAt` = clock, ids from generator); `Decisions numbered in write order`; `Superseding keeps the decision number`; `Rendering after merge equals the preview`; `Delta preview`; `Conflicting delta is not applied` (`details.conflicts`); `Invalid delta is not applied` (`details.issues`); `Empty delta releases locks`; `failed apply rolls back at service level` (in-memory repo `failVersionInsertFor` on the second item → apply rejects, no version, ops and locks unchanged); a refusal and an apply each log one `info` entry with `projectId`, `changeId`.
- [ ] **Step 7:** Implement `createDurableDocs` (reads; `conflicts` and `applyOnMerge` preload `CurrentVersions` from the tx before calling the synchronous `findConflicts`), `write-delta.ts` orchestrating in one transaction: `checks.ts` → `locksFor`/`lockHolder` in lock mode → **return any refusal before the first write** (a refusal commits the transaction, so nothing may be written before it) → `merge-op.ts` → `cascade.ts` → `putOp`/`deleteOp`/`addLock`; and `apply.ts` (in one transaction: `findConflicts` → `validate(applyDelta(...))` → `insertVersion` per op in `seq` order with numbers from `applyDelta`, plus a removed version for each living requirement of a removed capability, in requirement id order → `clearChange`, also for an empty delta; events built after); wrap each public method in `tracer.span("durable-docs.<method>")`. Run all service tests → PASS.
- [ ] **Step 8:** Barrel exports; `bun run check`; commit `feat(durable-docs): add DurableDocs service`.

## Task 7: Composition root wiring — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Easy
**Blocked by:** Task 6

**Files:** Modify `apps/web/package.json`, `apps/web/src/lib/server/composition/tokens.ts`, `wire.ts`, `compose.ts`, `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`, `bun.lock`

**Interfaces:** Consumes `createDurableDocs`, `createDocsRepository`, `docsMigrations`, `DocsTables`, `fixedSpecConcurrency`. Produces `DurableDocsToken`.

- [ ] **Step 1:** Failing tests: `wire.test.ts` "container from fakes" also resolves `DurableDocsToken` (test store with `[forgeMigrations, docsMigrations]`); `compose.test.ts` "Container from AppConfig" asserts the `202612080100_docs_create_tables` row in `kysely_migration` and `DurableDocsToken` resolves; new test `Durable docs service uses the app store` (A adds the product, B adds the product → `spec-locked` naming A, A applied, then `select version from docs_versions` on `<data dir>/livespec.db` via `bun:sqlite` returns `1`).
- [ ] **Step 2:** Add the dependency, token and `AppDatabase` extension; bind `DurableDocsToken` as `singleton` from `createDocsRepository(a.store, a.clock)` and `fixedSpecConcurrency("lock")`; migrate `[storeMigrations, forgeMigrations, docsMigrations]`. Tests PASS.
- [ ] **Step 3:** `bun run check` green; commit `feat(web): wire durable docs into the composition root`.

---

## Scenario → test

durable-docs:
- Living docs list every kind → `services/records.test.ts` › living docs list every kind
- Single product: Second product add refused → `services/write-delta.test.ts` › second product add refused
- Second product add fails on apply in detect mode → `services/detect.test.ts` › second product add fails on apply
- Concurrent product adds conflict → `services/locks.test.ts` › concurrent product adds conflict
- Rename keeps the item id → `services/records.test.ts` › rename keeps the item id
- History keeps old versions → `services/records.test.ts` › history keeps old versions (+ contract suite)
- Removed item leaves the living docs → `services/records.test.ts` › removed item leaves the living docs
- Requirements go with their capability → `services/records.test.ts` › requirements go with their capability (+ `apply-delta.test.ts`)
- Requirement added since the removal conflicts → `services/detect.test.ts` (+ `domain/conflicts.test.ts`)
- Base version recorded → `services/write-delta.test.ts` › base version recorded
- Second write keeps the base version → `services/write-delta.test.ts` › second write keeps the base version
- Removing an own addition drops it → `services/write-delta.test.ts` › removing an own addition drops it
- Decision removal refused → `services/write-delta.test.ts` › decision removal refused
- Change of a missing item refused → `services/write-delta.test.ts` › change of a missing item refused
- Invalid draft is accepted → `services/write-delta.test.ts` › invalid draft is accepted
- Requirement without a scenario fails → `domain/validate.test.ts` › no-scenario
- Requirement without SHALL or MUST fails → `domain/validate.test.ts` › missing-normative-word
- Duplicate requirement names fail → `domain/validate.test.ts` › duplicate-requirement
- Valid docs give no errors → `domain/validate.test.ts` › valid docs
- Undefined glossary term fails → `domain/validate.test.ts` › empty-definition
- Missing successor fails → `domain/validate.test.ts` › missing-successor
- Superseding keeps the decision number → `services/apply.test.ts` › superseding keeps the decision number
- Capability spec layout → `domain/render.test.ts` › capability spec layout
- Delta preview → `services/apply.test.ts` › delta preview
- Decision file layout → `domain/render.test.ts` › decision file layout
- Pending decision gets its merge number → `domain/apply-delta.test.ts` › pending decision number (+ `services/apply.test.ts`)
- Rendering twice gives identical bytes → `domain/render.test.ts` › rendering twice
- Insertion order does not matter → `domain/render.test.ts` › shuffled input (+ `services/records.test.ts` › two stores render identically)
- CRLF input is normalised → `domain/render.test.ts` › crlf normalised
- Second change refused with the holder named → `services/locks.test.ts` › second change refused
- Refused write changes nothing → `services/locks.test.ts` › refused write changes nothing
- Lock outlives a dropped operation → `services/locks.test.ts` › lock outlives a dropped operation
- Lock released after discard → `services/locks.test.ts` › released after discard
- Lock released after merge → `services/locks.test.ts` › released after merge
- Different requirements do not conflict → `services/locks.test.ts` (+ `domain/locks.test.ts`)
- Capability rename blocked by a requirement lock → `services/locks.test.ts` (+ `domain/locks.test.ts`)
- Rename blocked by a pending requirement add → `services/locks.test.ts` (+ `domain/locks.test.ts`)
- Requirement write blocked by a capability lock → `services/locks.test.ts` (+ `domain/locks.test.ts`)
- Moved base version is reported → `services/detect.test.ts` (+ `domain/conflicts.test.ts`)
- No conflict when nothing moved → `services/detect.test.ts`
- Removed item is reported → `services/detect.test.ts` (+ `domain/conflicts.test.ts`)
- Detect mode takes no lock → `services/detect.test.ts`
- Empty delta releases locks → `services/apply.test.ts`
- Merge produces new versions → `services/apply.test.ts`
- Decisions numbered in write order → `services/apply.test.ts`
- Rendering after merge equals the preview → `services/apply.test.ts`
- Conflicting delta is not applied → `services/apply.test.ts`
- Invalid delta is not applied → `services/apply.test.ts`
- Migration applies after earlier modules → `store/migration.test.ts`
- Repositories behave the same → `src/store/*-repository.test.ts` running `test/repository-contract.ts` + service tests via `forEachRepository`
- Failed apply rolls back → `test/repository-contract.ts` › failed version insert rolls back (+ `services/apply.test.ts` › failed apply rolls back at service level)

composition-root:
- Container from AppConfig → `tests/web/composition/compose.test.ts`
- Settings reach the adapters → `tests/web/composition/compose.test.ts` (unchanged)
- Store is closed last → `tests/web/composition/wire.test.ts` (unchanged)
- Container from fakes → `tests/web/composition/wire.test.ts`
- Tea config path reaches the forge services → `tests/web/composition/compose.test.ts` (unchanged)
- Durable docs service uses the app store → `tests/web/composition/compose.test.ts` › durable docs service uses the app store
