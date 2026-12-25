# references-forge-items Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Show the real title and state of every referenced issue and pull request from a stored copy that is refreshed while it is looked at.

**Architecture:** A new package `@livespec/forge-items` stores copies, reads them through a new `ForgePort.getItems`, and feeds the reference index through `forge-item.changed`. The composition root forces reads after messages, check changes and the application's own forge writes. In the browser, chips read the copies in one batch and one refresher per page keeps them current.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, Valibot, SvelteKit remote functions, e2e Army.

## Global Constraints

- Follow `coding-standards`, `ddd-standards` and, for `apps/web`, `svelte-coding-standards`. TDD: see each test fail first.
- Production code has no comments except JSDoc; no lint suppressions.
- Tests live in `packages/<name>/tests/` and `tests/web/`, never under `src/`.
- Exact versions, `bun` only. No new third-party dependency.
- Values from the specs: fresh for 60 000 ms, wait limit 10 000 ms (2 000 ms for `refreshForgeItems`), 50 numbers per GraphQL request, 5 Gitea requests at once, 100 items per refresh, item numbers of at most 9 digits.
- Titles and bodies never appear in logs or spans.
- Run `task check` before each task's last commit.

## Review Focus

1. **A title or body with quotes, emoji or 60 000 characters:** the copy holds it whole, only the index cuts it. Test in Task 3 (store).
2. **A forge call that throws instead of answering an error:** it counts as a failed read, and no promise rejection escapes. Test in Task 3 (service).
3. **Issue and pull request chips with the same number on one screen:** one is known, the other `not found`; the number is read once. Test in Tasks 3 and 6.
4. **More than 100 forge chips on one page:** two refresh commands, no 400. Test in Task 6 (refresher).
5. **A project deleted while its chips are shown:** the refresh fails with 404, the chips stay, and the page asks at most once a minute. Test in Task 6 (refresher).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ForgeItem` (`@livespec/contracts`) | new | `ForgeItemSummary & { readonly body: string }` | yes |
| `ForgePort.getItems` | new | `getItems(repo: RepoRef, numbers: readonly number[]): Async<readonly ForgeItem[], ForgeErrorCode>` | yes |
| `EventPayloads["forge-item.changed"]` | new | `{ readonly kind: "issue" \| "pull-request"; readonly number: number; readonly version: number }` | yes |
| `ForgeItemRef` (`@livespec/references`) | new | `Readonly<{ kind: "issue" \| "pull-request"; number: number }>` | yes |
| `forgeItemOf` (`@livespec/references`) | new | `(ref: Reference) => ForgeItemRef \| undefined` | yes |
| `MAX_FORGE_ITEM_NUMBER` (`@livespec/references`) | new | `999_999_999` (added in the final review: one copy of the 9-digit limit for `forgeItemOf` and the remote schemas) | yes |
| `distinctReferences` (`@livespec/requests`) | new | `(content: RequestContent) => readonly Reference[]` (reaches the root entry because `request.ts` is exported whole) | yes |
| `FORGE_ITEM_KINDS` (`@livespec/references`) | new | `readonly ["issue", "pull-request"]` | yes |
| `GithubForgeOptions.graphqlUrl` | new | `(host: string) => string`, optional | no |
| `GithubHttp.graphql` | new | `<T>(r: { op: string; query: string; variables: Readonly<Record<string, unknown>> }, data: v.GenericSchema<unknown, T>) => Async<{ data: T \| null; errors: readonly GraphqlError[] }, ForgeErrorCode>` | no |
| `GraphqlError` | new | `{ type?: string; path?: readonly (string \| number)[] }` | no |
| `ForgeItemCopy` (`@livespec/forge-items`) | new | `Readonly<{ kind: ForgeItemRef["kind"]; number: number; title: string; body: string; state: "open" \| "closed" \| "merged"; version: number; readAt: Date }>` | yes |
| `applyRead` | new | `(previous: ForgeItemCopy \| undefined, read: ForgeItem, readAt: Date) => { copy: ForgeItemCopy; changed: boolean }` | no |
| `isDue` | new | `(readAt: Date \| undefined, now: Date) => boolean`; true from 60 000 ms on | no |
| `ForgeItemAnswer` | new | `{ status: "known"; item: ForgeItemCopy } \| { status: "missing" } \| { status: "unread" }` | yes |
| `ForgeItemLookup` | new | `ForgeItemAnswer & { due: boolean }` | yes |
| `LoadMode` | new | `"if-old" \| "now" \| "after-write"` | yes |
| `ForgeItemsService` | new | `{ load(projectId: ProjectId, items: readonly ForgeItemRef[], mode: LoadMode, waitMs?: number): Promise<readonly ForgeItemAnswer[]>; lookup(projectId: ProjectId, items: readonly ForgeItemRef[]): Promise<readonly ForgeItemLookup[]>; close(): Promise<void> }` | yes |
| `ForgeItemsForge` | new | `{ forProject(projectId: ProjectId): Promise<Result<{ forge: Pick<ForgePort, "getItems">; repo: RepoRef }, DomainError<string>>> }` | yes |
| `createForgeItemsService` | new | `(deps: { db; forge: ForgeItemsForge; clock; timers: Timers; ids; bus; logger; tracer }) => ForgeItemsService` | yes |
| `forgeItemSource` | new | `ItemSource<ForgeItemsTables>`, name `forge-items` | yes |
| Table `forge_items` | new | `project_id text, number integer, kind text, title text, body text, state text, version integer, read_at integer`, primary key `(project_id, number)` | no |
| Table `forge_item_misses` | new | `project_id text, number integer, checked_at integer`, primary key `(project_id, number)` | no |
| `ReferenceReader.resolve` (`@livespec/mcp`) | modified | `status` also `"unavailable"` | yes |
| `EvidenceResolver.load` (`@livespec/requests`) | new | `(projectId: ProjectId, refs: readonly Reference[]) => Promise<readonly Reference[]>`: the references that could not be checked | yes |
| `RequestErrorCode` | modified | also `"evidence-unavailable"`, details `{ references: string[] }` | yes |
| `watchedProjectForge` (`apps/web`) | new | `(inner: ProjectForge, written: (projectId: ProjectId, item: ForgeItemRef) => void, logger: Pick<Logger, "warn">) => ProjectForge` (logger added in the final review: a throwing callback must be logged, not dropped) | no |
| `ForgeItemView` (`apps/web`) | modified | `{ status: "known"; number; kind; title: string; state: string; url: string; due: boolean } \| { status: "missing" \| "unread"; number; kind; url: string; due: boolean }` | no |
| `refreshForgeItems` (`apps/web`) | new | `command({ projectId, items: { kind, number }[] (1 to 100), force: boolean }) => void` | no |
| `resolveForgeItemArgSchema.number` | modified | at most 999 999 999 | no |
| `ForgeRefresher` (`apps/web`) | new | see Task 6 | no |
| `ChatVersions` (`apps/web`) | modified | also `forge: number` | no |

---

## Task 1: Event, reference helper and search rule — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/orchestrator/src/server/event-routing.ts`, `packages/usage/src/store/facts-projector.ts`
- Modify: `packages/references/src/domain/kinds.ts`, `packages/references/src/index.ts`, `packages/references/src/store/search-queries.ts`
- Create: `packages/references/src/domain/forge-item.ts`
- Modify: `packages/orchestrator/src/domain/forge-items.ts`, `packages/orchestrator/src/server/shape-sources.ts` (type import)
- Test: `packages/contracts/tests/events/catalog.test.ts`, `packages/references/tests/domain/forge-item.test.ts`, `packages/references/tests/server/search.test.ts`, `packages/orchestrator/tests/domain/forge-items.test.ts`

- [ ] **Step 1:** In `catalog.test.ts` add the sample `"forge-item.changed": { kind: "pull-request", number: 30, version: 2 }`, append the type to the expected list (50 types, last), extend its exhaustive switch, raise the count from 49, shift the assertions that read the last types with `.at(-n)`, and add the test `Forge item changed event`. Run `bun test packages/contracts/tests/events`; expect FAIL.
- [ ] **Step 2:** Add the event as the last catalog entry and the last `EVENT_TYPE_KEYS` entry. Route it as ignored in `event-routing.ts` and as a no-op case in `facts-projector.ts`. Expect PASS.
- [ ] **Step 3:** Write `forge-item.test.ts`:

```ts
const ref = (kind: Reference["kind"], id: string): Reference => ({ kind, id, version: 1 });

test("Issue reference names an item", () => {
  expect(forgeItemOf(ref("issue", "12"))).toEqual({ kind: "issue", number: 12 });
  expect(forgeItemOf(ref("pull-request", "999999999"))?.number).toBe(999_999_999);
});
test.each([
  ["issue", "legacy"], ["issue", "012"], ["issue", "0"], ["issue", "1234567890"], ["change", "12"],
] as const)("Other ids name no item: %s/%s", (kind, id) => {
  expect(forgeItemOf(ref(kind, id))).toBeUndefined();
});
```

- [ ] **Step 4:** Implement `forgeItemOf` in `forge-item.ts` and `FORGE_ITEM_KINDS` in `kinds.ts`; export both from the root entry. Expect PASS.
- [ ] **Step 5:** Make the orchestrator's `forgeItemsOf` use `forgeItemOf` and delete its own regular expression and type (`ForgeItem` becomes `ForgeItemRef`). Its existing tests stay green.
- [ ] **Step 6:** In `search.test.ts` add `Issues need their prefix`: index a change and an issue titled `rate limit`, the issue with text `burst`. `rate limit`, the empty query and `burst` return no issue; `is:rate limit` returns only the issue. Expect FAIL.
- [ ] **Step 7:** In `titlesOf` and `textMatches`, when `kind` is undefined, add `where("kind", "not in", FORGE_ITEM_KINDS)` (qualified as `reference_items.kind` in the join). Expect PASS.
- [ ] **Step 8:** Run `task check`; commit `feat(references): name forge items and keep them out of plain searches`.

---

## Task 2: Read items by number — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/forge/port.ts`, `packages/contracts/tests/ports/forge/fake.ts`, `packages/contracts/tests/ports/forge/fake.test.ts`, `packages/contracts/tests/testing/forge.ts`
- Create: `packages/forge/src/github/graphql.ts` (error mapping), `packages/forge/src/github/items.ts`, `packages/forge/src/gitea/items.ts`
- Modify: `packages/forge/src/github/{http,forge}.ts`, `packages/forge/src/gitea/forge.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/server/{forge-fixture,fixture-counters}.ts` (`getItems` obeys `failItemReads` and counts as the new `forgeReads`)
- Test: `packages/forge/tests/github/items.test.ts`, `packages/forge/tests/gitea/items.test.ts`, `tests/web/dev-fixture/fixture-modes.test.ts`, `tests/web/dev-fixture/forge-fixture.test.ts`
- Record: `packages/forge/tests/fixtures/github/contract.json`, `packages/forge/tests/fixtures/gitea/contract.json`

**Interfaces:** Produces `ForgePort.getItems`, `ForgeItem`, and the fake's control hook `InMemoryForge.setItemState(repo: RepoRef, number: number, state: "open" | "closed" | "merged"): void`.

- [ ] **Step 1:** In the contract suite add `items are read by number` (create two issues, close the second, open one pull request; read `[a, b, pr, 999_999_999, a]`; compare sorted by number: three items, kinds `issue`, `issue`, `pull-request`, states `open`, `closed`, `open`, each body ends with the created one) and `items of an unknown repository` (`{ ...s.repo, name: `${s.repo.name}-missing` }` answers `not-found`). In `fake.test.ts` test `setItemState`. Expect FAIL.
- [ ] **Step 2:** Add the port method with JSDoc for its rules (each found item once, unknown numbers left out, lost repository is `not-found`, empty input gives an empty answer), then the fake. Expect PASS for the fake.
- [ ] **Step 3:** Write `github/items.test.ts` over `setup([...answers])` of the test kit:
  - `Many items in one request`: 50 numbers → `requests` has length 1, method `POST`, URL `https://api.github.com/graphql`.
  - `More than 50 items`: 51 numbers → 2 requests, 51 items. A repeated number is sent once. No numbers → no request, `ok([])`.
  - `Unknown number next to known ones`: `n999: null` with error `{ type: "NOT_FOUND", path: ["repository", "n999"] }` → items 12 and 30, states `closed` and `merged` for `CLOSED` and `MERGED`.
  - `GraphQL rate limit` (types `RATE_LIMITED` and `RATE_LIMIT`, one request, no wait), `Repository not found` (`repository: null`, path `["repository"]`), `Other GraphQL errors` (`FORBIDDEN` and `INSUFFICIENT_SCOPES` → `unauthorized`; `SOMETHING` or no type → `unavailable`).
  - `GitHub Enterprise endpoint`: connection host `ghe.example` → `https://ghe.example/api/graphql`.
  - A 401 is retried once with a fresh token; the span is `forge.github.getItems`.
- [ ] **Step 4:** Implement. `GithubHttp.graphql` posts `{ query, variables }` through the existing `answer`, so token refresh, waits and redaction are shared. The query has variables `owner` and `name` and one alias `n<number>: issueOrPullRequest(number: <number>)` per number, selecting `__typename` and, on `Issue` and `PullRequest`, `number title body state url`. `items.ts` splits into chunks of 50 and stops at the first failure. Expect PASS.
- [ ] **Step 5:** Write `gitea/items.test.ts`: `One request per item`, `Unknown number` (repository path requested once), `Lost repository`, `Requests in flight are limited` (12 numbers over a `fetch` that counts open calls; maximum is 5), a 500 fails the call, a null body becomes `""`. Implement with `mapBounded(numbers, 5, …)` and `toItemSummary`. Expect PASS.
- [ ] **Step 6:** Add `getItems` to the fixture's counting forge and `forgeReads` to its counters; update the counter snapshots in the two fixture tests.
- [ ] **Step 7:** Record the Gitea cassette with `bun packages/forge/scripts/record-gitea.ts` (Docker, throwaway container). Record the GitHub cassette with the command in `packages/forge/README.md`, sandbox `ttdua/livespec-forge-sandbox`, user `ttdua`. It writes issues, branches and pull requests to that repository: check `gh auth status` first. Review both files for personal data.
- [ ] **Step 8:** Run `bun test packages/forge packages/contracts` and `task check`; commit `feat(forge): read issues and pull requests by number`.

---

## Task 3: The forge items package — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/forge-items/package.json` (exports `.` and `./testing`; the four allowed dependencies), `packages/forge-items/src/index.ts`
- Create: `packages/forge-items/src/domain/forge-item.ts` (`applyRead`, `isDue`, types)
- Create: `packages/forge-items/src/store/{schema,migrations,forge-item-repository}.ts`
- Create: `packages/forge-items/src/server/{ports,running-reads,forge-reader,forge-items-service,item-source}.ts`
- Create: `packages/forge-items/tests/testing/index.ts` (`FakeForgeItemsForge`: answers held back until released, a call list, failure and throw modes)
- Modify: `package.json`, `bun.lock`
- Test: `packages/forge-items/tests/domain/forge-item.test.ts`, `packages/forge-items/tests/store/repository.test.ts`, `packages/forge-items/tests/server/{service,concurrency,item-source}.test.ts`, `tests/repo/forge-items-entries.test.ts`, `tests/repo/forge-items-guard.test.ts` (both after the scouts ones)

**Units:**
- `running-reads.ts` owns which read is registered for a project and number: `register(keys, read)`, `current(key)`, `owns(key, read)`, `release(read)`. No I/O.
- `forge-reader.ts` performs one read: asks the forge, stores what it still owns in one `transact`, publishes, and reports `"stored"` or `"failed"` for each number it still owns. It never rejects.
- `forge-items-service.ts` decides what to read and builds the answers.

**Rules the tests must pin:**
- `now` and `after-write` register before the first `await` of `load`. `if-old` looks the store up first, then checks the running reads again and registers without an `await` in between.
- The read time is `clock.now()` at registration.
- Ownership is checked, and the previous copies are read, inside the `transact` callback right before the write, always through `uow.trx`. A read drops the numbers it lost. Its registration is released only after the transaction ended.
- A waiting `load` waits until no read is registered for its numbers, its wait limit has passed on `Timers`, or the service closes; then it reads the store once and clears its timer.
- The outcome is kept per number and comes from the last read that owned the number. It is handed only to the loads waiting for that number and then forgotten. When the wait ran out or the service closed, only the numbers whose read was still running have no outcome (changed in the Task 3 review: a confirmed miss must not become `unread` because another number is slow).
- An item without a copy is `missing` only when its miss is stored and the outcome of its number is `"stored"`, or nothing had to be read. Otherwise it is `unread`.
- `close()` in this order: mark closed, drop all ownership, wake the waiters, then wait for every `load` that already started (also one still in its first store read) and for a running transaction. Test it with the first lookup held back. The mark is checked again before registering and before `getItems` is called.
- After `close()`, `load` answers from the store without a read, and `lookup` works until the store is destroyed.

- [ ] **Step 1:** Write the domain tests: first read gives version 1 and `changed`; an equal read gives the same version, `changed: false` and the new `readAt`; each of kind, title, body and state raises the version by 1; `isDue` is false at 59 999 ms, true at 60 000 ms and true for `undefined`. Implement. Add the guard and entries tests (`Domain stays pure`).
- [ ] **Step 2:** Write the repository tests over `createTestStore`: copies keyed per project (`Same number in two projects`), a stored copy removes the miss of its number, a miss is not stored for a number with a copy, a body of 60 000 characters with quotes and emoji reads back equal, and a lookup of 40 items runs one query per table (count with Kysely's `log`). Migration `202701060000_forgeitems_create_tables`, module `forgeitems`. Implement.
- [ ] **Step 3:** Write `service.test.ts` with `ManualClock`, `ManualTimers`, `InMemoryEventBus` and an `InMemoryForge`, one test per scenario of Stored copy, Version, Loading, Items the forge does not have, Failed forge reads, Looking up and Traced. Also: an issue and a pull request with number 30 in one call read the number once and answer `missing` and `known`; a forge that throws answers like a failed one; the failure log has `projectId` and `code` only; a failed store write is logged and does not reject.
- [ ] **Step 4:** Implement the service for one caller at a time. Expect PASS.
- [ ] **Step 5:** Write `concurrency.test.ts` with `FakeForgeItemsForge`, one test per scenario of Shared reads, Read after a write, Limited wait and Closing. The central one:

```ts
test("Slow answer from before the merge", async () => {
  const before = h.service.load(P1, [PR30], "now");
  const after = h.service.load(P1, [PR30], "after-write");
  await h.forge.answer(1, [pull(30, "merged")]);
  await h.forge.answer(0, [pull(30, "open")]);
  expect(stateOf(await after)).toBe("merged");
  expect(stateOf(await before)).toBe("merged");
  expect(stateOf(await h.service.lookup(P1, [PR30]))).toBe("merged");
});
```

  Also: a replaced read of numbers 30 and 31 still stores 31; `Replaced while waiting for the store`, with the store's connection held by an open transaction; a caller whose number moved to a failing read gets `unread`, although its first read stored other numbers. `ManualTimers` does not keep delays, so wrap it in a recorder and check 10 000 ms, and the given `waitMs`.
- [ ] **Step 6:** Implement the running reads until all pass. Run the file 20 times (`bun test --rerun-each 20 packages/forge-items/tests/server/concurrency.test.ts`); expect no failure.
- [ ] **Step 7:** Write `item-source.test.ts` with the references projector attached: `Loaded issue is searchable`, `Changed issue`, and a number whose kind changes leaves one index entry. Implement `forgeItemSource`.
- [ ] **Step 8:** Run `task check`; commit `feat(forge-items): keep copies of referenced issues and pull requests`.

---

## Task 4: Unavailable items in the agent tools and requests — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/mcp/src/ports.ts`, `packages/mcp/src/tools/shared-read.ts` (the description of `read_item` names `unavailable`; that of `search_project` says that issues and pull requests need the prefix `is:` or `pr:`)
- Modify: `packages/requests/src/server/{ports,admission,reads}.ts`, `packages/requests/src/domain/request.ts`, `packages/requests/tests/fakes/ports.ts` (`FakeEvidenceResolver.setUnavailable(ref)` and a `loads` call list)
- Modify: `apps/web/src/lib/server/composition/requests-adapters.ts` (`load` answers `[]` until Task 5)
- Test: `packages/mcp/tests/tools/shared-read.test.ts`, `packages/requests/tests/server/commands.test.ts`, `packages/requests/tests/server/reads.test.ts`, `packages/requests/tests/user/answers.test.ts`

- [ ] **Step 1:** Test that `read_item` over a reader answering `{ status: "unavailable", referencedVersion: 1 }` gives outcome `ok` with that status and no `item`. Widen the port type. Expect PASS.
- [ ] **Step 2:** Write the request tests: `Forge down while opening`, `Missing evidence is reported first`, `Claim that could not be checked`, `Forge down while revising` (revision unchanged), `Repeated key while the forge is down` (`load` is not called), and `load` gets evidence and claim references once each. In the reads and answers tests: `Answering does not load` (`loads` stays empty). Expect FAIL.
- [ ] **Step 3:** In `admit`, call `load` with the distinct references, then `resolveMany` with the evidence. Of the evidence references that `resolveMany` answers as `missing`, those not returned by `load` refuse with `unresolved-evidence`; when there are none, those returned by `load` refuse with `evidence-unavailable`. A reference that resolves is accepted even when `load` returned it. Move `distinctReferences` to take `RequestContent`, so both callers share it. Expect PASS.
- [ ] **Step 4:** Run `task check`; commit `feat(requests): refuse evidence the forge cannot confirm with its own code`.

---

## Task 5: Wiring — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 3, Task 4

**Files:**
- Create: `apps/web/src/lib/server/composition/wire-forge-items.ts` (`bindForgeItems`, `startForgeItems`), `apps/web/src/lib/server/composition/forge-items-adapters.ts` (`itemReaderOf`, trigger handlers), `apps/web/src/lib/server/composition/watched-project-forge.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens,compose,wire,wire-mcp,wire-requests,requests-adapters}.ts`, `apps/web/package.json`, `bun.lock`
- Modify: `tests/web/support/{app-modules,sessions}.ts`, `tests/web/composition/support/app-setup.ts`, `tests/web/composition/{wire,compose}.test.ts` (migrations and resolved tokens)
- Test: `tests/web/composition/forge-items.test.ts`, `tests/web/composition/watched-project-forge.test.ts`

**Interfaces:** Produces `ForgeItemsToken: Token<ForgeItemsService>`. `ProjectForgeToken` becomes the watched forge; the plain one is the internal `PlainProjectForgeToken`, which takes `a.projectForge` when given and which only the forge items service resolves.

- [ ] **Step 1:** Write `watched-project-forge.test.ts` over an `InMemoryForge`: each of `createIssue`, `closeIssue`, `createPullRequest`, `updatePullRequest`, `closePullRequest`, `squashMerge` reports its item once after success; `Unclear outcome is checked` for the calls on a known number; a `createIssue` that fails, and a `conflict`, report nothing; `Label starts no read` for `addLabels`, `removeLabel`, `ensureLabel`, `comment` and every read; the answer is the inner one, also when the callback throws. Implement with an object literal of type `ForgePort` that names every method.
- [ ] **Step 2:** Write `forge-items.test.ts` with the app setup: `Forge items resolve`, `Late answer after disposal`, `Sent message forces a read` (one `getItems` call with both numbers; the post resolves while the answer is held), `Orchestrator message forces nothing`, `Agent gets the forced read` (through the bound tool registry), `Checks changed`, `Merge is shown`, `Read an issue without a stored copy`, `Forge down without a copy`, `Forge down with an old copy`, and opening a question that cites issue 12 with the forge up and down. Expect FAIL.
- [ ] **Step 3:** Bind the service with `systemTimers` and `dispose: (s) => s.close()`. Add the migrations to `compose.ts` after `referencesMigrations`, the tables to `AppDatabase` and `forgeItemSource` to the references projector.
- [ ] **Step 4:** `itemReaderOf(search, forgeItems)` loads the item of a forge reference in mode `if-old`; `unread` answers `unavailable`, anything else goes to `search.resolve`. `evidenceResolverOf(...).load` loads all forge references in one call and returns the `unread` ones.
- [ ] **Step 5:** `startForgeItems` subscribes before `startOrchestrator` in `compose.ts`. The message handler reads the message from the chat store, returns for orchestrator messages, and calls `load(..., "now")` without awaiting it; a rejection is logged. The subscriptions end on disposal.
- [ ] **Step 6:** Expect PASS. Run `task check`; commit `feat(web): load forge items for agents, messages and own writes`.

---

## Task 6: Chips from stored copies — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Hard
**Blocked by:** Task 5

**Files:**
- Modify: `apps/web/src/lib/features/references/server/references.service.ts`, `domain/{views,chip-view}.ts`, `schemas/references.schema.ts`, `remote/references.remote.ts`, `hooks/use-reference-chip.svelte.ts`, `components/ReferenceChip.svelte`, `index.ts`
- Create: `apps/web/src/lib/features/references/domain/forge-refresher.ts`, `apps/web/src/lib/features/references/hooks/page-forge-refresher.svelte.ts`
- Modify: `apps/web/src/lib/features/chat/components/widgets/ForgeCard.svelte`
- Test: `tests/web/references/{references.service,chip-view,forge-refresher}.test.ts`, `tests/web/references/references.schema.test.ts`

**Interfaces:**

```ts
export type ShownItem = Readonly<{ projectId: string; kind: ForgeItemKind; number: number }>;
export type ForgeRefresherDeps = Readonly<{
  now: () => number;
  /** Runs `fn` after `ms`; returns its cancel function. */
  schedule: (fn: () => void, ms: number) => () => void;
  visible: () => boolean;
  /** One command: at most 100 items of one project. */
  send: (projectId: string, items: readonly ShownItem[], force: boolean) => Promise<void>;
}>;
export interface ForgeRefresher {
  /** The item is shown until the returned function is called; counted per caller. */
  show(item: ShownItem): () => void;
  /** The chip was resolved; `due` as the server said. */
  resolved(item: ShownItem, due: boolean): void;
  /** The item's forge page was opened. */
  opened(item: ShownItem): void;
  /** The page became visible or got the focus. */
  woke(): void;
}
```

**Refresher rules:** due items are collected with `schedule(fn, 0)` and go out together. Commands are sent one after another, never two at once. Every send also carries the shown items not asked for in the last minute, so a busy page cannot starve its older chips. An item first shown fresh counts as asked at that moment. The timer runs one minute after the last answer, success or failure, or after the first item was shown. While hidden nothing is sent; `woke` sends at once the due items never asked for and the items last asked for at least a minute ago. `woke` sends opened items that are still shown with `force: true`, in their own command, and forgets the others.

- [ ] **Step 1:** Rewrite the `resolveForgeItems` tests: views come from `lookup` in input order with one call per project and no forge call (`Resolving reads no forge`); an issue and a pull request with the same number; unknown project. Add `refresh(projectId, items, force)`: mode `if-old` or `now`, wait limit 2 000 ms (`Slow forge does not hold the page`), unknown project. Expect FAIL, implement, expect PASS. The service no longer takes `ProjectForge`.
- [ ] **Step 2:** Update the `chip-view` tests: known → title and state (`Open pull request chip`, `Closed issue chip` with `Old crash`, `Merged pull request chip`); missing → label, `not found` (`Unknown forge item`); unread → label, empty state, link (`Forge unreachable`); `forgeNumber("1234567890")` is `undefined`. Implement, with `forgeNumber` built on `forgeItemOf` instead of its own regular expression; `not open` disappears.
- [ ] **Step 3:** Schema tests: 0 and 101 items are refused (`Too many items`), 1 and 100 pass, number 1 000 000 000 is refused, in both schemas. Implement. `refreshForgeItems` runs the service, answers 404 for an unknown project, then `await requested(resolveForgeItem, 100).refreshAll()`.
- [ ] **Step 4:** Write `forge-refresher.test.ts` with a manual clock and schedule: `Visible page refreshes every minute`, `Only fresh copies are shown`, `Hidden page asks nothing`, `Page opened in the background`, `Failing forge is not asked in a loop` (also when `send` rejects), `Return from the forge page`, `Return without having opened a link`, an opened item no longer shown is not sent, 150 items give two sends and two projects give two sends, the second only after the first was answered, an item shown by two chips is sent once and stays until both are gone, no timer is left when nothing is shown, and a new due chip every 30 seconds does not starve an older one. Implement as a plain class.
- [ ] **Step 5:** `page-forge-refresher.svelte.ts` creates the refresher once in the browser, never on the server, with `document.visibilityState`, `visibilitychange` and `focus`. `send` calls `refreshForgeItems(...).updates(...items.map(resolveForgeItem))`.
- [ ] **Step 6:** In `useReferenceChip`, an `$effect` shows the forge item and another reports `resolveForgeItem(args).current?.due`; the hook gains `openedForge(): void`. `ReferenceChip` and `ForgeCard` call it on `click` and `auxclick` of the link. Check the components with the Svelte autofixer (`svelte-code-writer` skill).
- [ ] **Step 7:** Run `task check` and open a chat with chips in `task dev:web`; expect one `resolveForgeItem` batch and one `refreshForgeItems` for the first render. Commit `feat(web): show forge chips from stored copies and refresh them while shown`.

---

## Task 7: Chat updates and picker — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Normal
**Blocked by:** Task 6

**Files:**
- Create: `apps/web/src/lib/features/chat/domain/coalesced.ts`; Test: `tests/web/chat/coalesced.test.ts`
- Modify: `apps/web/src/lib/features/chat/server/chat-version.ts`, `domain/{views,version-follower,refresh-refs,picker-items}.ts`, `hooks/use-chat.svelte.ts`
- Test: `tests/web/chat/{chat-version,chat-view,mutation-cover,picker}.test.ts`

- [ ] **Step 1:** Tests: `forge-item.changed` raises only `forge`, and the stream yields it; the follower reports a change of `forge` alone; after `rebase` with versions whose `forge` is newer than the last seen one, `flush` still reports `forge` (and only that); five changes of `forge` during a running refresh lead to one more refresh; `shownForgeItems(entries)` returns each forge item of texts and widgets once and skips `issue/legacy`; `refreshableRefs` still leaves them out. Expect FAIL.
- [ ] **Step 2:** Add `forge` to `ChatVersions` and to every comparison of versions. In `#refreshChanged`, a changed `forge` refreshes `resolveForgeItem` for `shownForgeItems` and nothing else; a changed `items` no longer returns early past it. `rebase` keeps the `forge` value seen before, because the response of a mutation carries no forge chips. A small `coalesced(run)` helper in `domain/` allows one running and one following refresh. Expect PASS.
- [ ] **Step 3:** Picker test `Issue found with its prefix`: a hit `{ kind: "issue", title: "Rate limit bug", path: "#12", reference: "ref:issue/12@4" }` gives the label `#12 Rate limit bug` and the reference at version 1. Implement in `refItems` through `forgeItemOf` and `forgeChipOf`.
- [ ] **Step 4:** Run `task check`; commit `feat(chat): follow changed forge items and pick them with a prefix`.

---

## Task 8: Browser tests and documents — implements 8

**Covers:** 8.1, 8.2, 8.3, 8.4
**Difficulty:** Hard
**Blocked by:** Task 7

**Files:**
- Modify: `apps/web/src/lib/features/dev-fixture/schemas/chat-seed.ts`, `server/{chat-seed,chat-seed-ports,forge-fixture,specs-seed}.ts`, `remote/fixture.remote.ts`
- Modify: `tests/e2e/support/chat-seed.ts`, `tests/journeys/support/seed.ts`, `tests/web/dev-fixture/chat-seed.test.ts`
- Modify: `tests/e2e/{reference-chips,chat-live,chat-request-count}.check.ts`, and other request count checks whose pages show forge chips
- Create: `tests/e2e/forge-refresh.check.ts`; Modify: `tests/repo/native-actions.json`
- Modify: `tests/journeys/chat-compose.journey.ts`; Record: `.e2e/cache/`
- Modify: `docs/design/workbench/{03-change-breakdown,20-agents,30-platform}.md`, `packages/forge/README.md`

- [ ] **Step 1:** `seedChat`'s `forgeItems[]` gain optional `copy` (a state): the item is seeded in that state, loaded through `ForgeItemsToken`, then set to `state` on the forge. Add the fixture command `chatForgeItem({ projectId, number, state, load })`, which changes the forge and, with `load`, loads the item in mode `now`. `chatCalls` also returns `forgeReads`. Test in `chat-seed.test.ts`.
- [ ] **Step 2:** Update the checks:
  - `reference-chips`: 25 chips with fresh copies cost one `resolveForgeItem`, no refresh, no forge read and no forge list. `Closed issue chip` shows `closed`; add `Merged pull request chip`, `Unknown forge item` and `Chip without a copy fills in`. `Forge unreachable` stays.
  - `chat-live`: `Change event does not read the forge` and `New forge chip is resolved once` count `forgeReads`; add `Issue card updates live` with `chatForgeItem`, and `Earlier chip of the same item`.
  - `chat-request-count`: both pages use fresh copies, each seeded right before its render because freshness follows the real clock; add `Items without copies cost one refresh`.
- [ ] **Step 3:** `forge-refresh.check.ts`: `Refresh carries the chips` (a specs dialog without the chat: `seedChat` with the `repo` and its `forgeItems` first, then `seedSpecs` with the same `repo`, which reuses the project and its account; the dialog shows a new seeded requirement with 3 forge chips, `Burst` stays as it is), `Unknown project of a refresh`, `Send with an unreadable forge` and `Return from the forge page`. In the last one an init script cancels the navigation of forge links, so no request leaves the machine; the agent clicks the chip, the test closes the issue with `chatForgeItem` and dispatches `focus`. Add the reviewed entry for that `evaluate` (`not-expressible`: no user goal in one page can leave the window and return to it).
- [ ] **Step 4:** Journeys in `chat-compose.journey.ts`, both seeded with issue 12 `Rate limit bug`: `Livespec references in the composer / Issue found with its prefix`, and `Forge items of a sent message / Sent chip shows the new state` (`copy: "open"`, `state: "closed"`; the user finds the issue with `@is:rate` and sends it; the chip ends as `closed`).
- [ ] **Step 5:** Record the changed files with `task e2e:technical:record -- <file> --workers 1` and `task e2e:journeys:record -- --workers 1`, run `bun fmt --no-script .e2e/cache`, then `task e2e`. Expect every test to replay.
- [ ] **Step 6:** Documents: `03-change-breakdown.md` gets the change in its module table and wave; `20-agents.md` › References and search says that issues and pull requests are kept when referred to and need `is:` or `pr:`; `30-platform.md` §1b names the refresh of shown forge items as the exception to no polling, and its tool table says that `read_item` can answer `unavailable`; the forge README describes `getItems`.
- [ ] **Step 7:** Run `task check`; commit `test(web): cover stored forge items in the browser`.

---

## Scenario → test

Paths: `C` = `packages/contracts/tests`, `F` = `packages/forge/tests`, `I` = `packages/forge-items/tests`, `R` = `packages/references/tests`, `W` = `tests/web`, `E` = `tests/e2e`, `J` = `tests/journeys`. A test has the scenario's name unless another is given. "Existing" tests must stay green.

**`composition-root`**

- Forge items resolve → `W/composition/forge-items.test.ts`
- Late answer after disposal → `W/composition/forge-items.test.ts`
- Sent message forces a read → `W/composition/forge-items.test.ts`
- Orchestrator message forces nothing → `W/composition/forge-items.test.ts`
- Agent gets the forced read → `W/composition/forge-items.test.ts`
- Checks changed → `W/composition/forge-items.test.ts`
- Merge is shown → `W/composition/forge-items.test.ts`
- Unclear outcome is checked → `W/composition/watched-project-forge.test.ts`
- Label starts no read → `W/composition/watched-project-forge.test.ts`

**`domain-contracts`**

- Catalog is closed and complete → `C/events/catalog.test.ts`, updated
- Payloads carry their subjects → `C/events/catalog.test.ts`, updated
- Session activity event → `C/events/catalog.test.ts` (existing)
- Handlers switch exhaustively → `C/events/catalog.test.ts` (existing)
- Workflow outcome events → `C/events/catalog.test.ts` (existing)
- Input and routing events → `C/events/catalog.test.ts` (existing)
- Change lifecycle events → `C/events/catalog.test.ts` (existing)
- Request round events → `C/events/catalog.test.ts` (existing)
- Docs live signals → `C/events/catalog.test.ts` (existing)
- Shaping lifecycle events → `C/events/catalog.test.ts` (existing)
- Decider event with a tier move → `C/events/catalog.test.ts` (existing)
- Project removed event → `C/events/catalog.test.ts` (existing)
- Units changed event → `C/events/catalog.test.ts` (existing)
- Chat message event → `C/events/catalog.test.ts` (existing)
- Reviews changed event → `C/events/catalog.test.ts` (existing)
- Scouts changed event → `C/events/catalog.test.ts` (existing)
- Forge item changed event → `C/events/catalog.test.ts`
- Created issue reads back → `C/testing/forge.ts` (existing)
- Labels are added and removed → `C/testing/forge.ts` (existing)
- Search finds an issue by its title → `C/testing/forge.ts` (existing)
- Open issues are listed → `C/testing/forge.ts` (existing)
- Closed issue leaves the open list → `C/testing/forge.ts` (existing)
- Reachable repositories include the fixture → `C/testing/forge.ts` (existing)
- Open issues and pull requests are listed together → `C/testing/forge.ts` (existing)
- Search finds a pull request by its title → `C/testing/forge.ts` (existing)
- Items are read by number → `C/testing/forge.ts`, run by the fake and both adapters
- Items of an unknown repository → `C/testing/forge.ts`, run by the fake and both adapters

**`forge-gitea`**

- One request per item → `F/gitea/items.test.ts`
- Unknown number → `F/gitea/items.test.ts`
- Lost repository → `F/gitea/items.test.ts`
- Requests in flight are limited → `F/gitea/items.test.ts`

**`forge-github`**

- Many items in one request → `F/github/items.test.ts`
- More than 50 items → `F/github/items.test.ts`
- GitHub Enterprise endpoint → `F/github/items.test.ts`
- Unknown number next to known ones → `F/github/items.test.ts`
- GraphQL rate limit → `F/github/items.test.ts`
- Repository not found → `F/github/items.test.ts`
- Other GraphQL errors → `F/github/items.test.ts`

**`forge-items`**

- Domain stays pure → `tests/repo/forge-items-guard.test.ts`
- Only items asked for are stored → `I/server/service.test.ts`
- Item deleted on the forge → `I/server/service.test.ts`
- Same number in two projects → `I/store/repository.test.ts` and `I/server/service.test.ts`
- Closed issue raises the version → `I/server/service.test.ts`
- Unchanged item → `I/server/service.test.ts`
- Fresh copy is not read → `I/server/service.test.ts`
- Old copy is read again → `I/server/service.test.ts`
- Forced read of a fresh copy → `I/server/service.test.ts`
- Only what is needed is read → `I/server/service.test.ts`
- Two callers, one read → `I/server/concurrency.test.ts`
- Reader joins a forced read → `I/server/concurrency.test.ts`
- Slow answer from before the merge → `I/server/concurrency.test.ts`
- Waiting caller gets the new result → `I/server/concurrency.test.ts`
- Replaced while waiting for the store → `I/server/concurrency.test.ts`
- Read after a write fails → `I/server/concurrency.test.ts`
- Unknown number is not read again at once → `I/server/service.test.ts`
- Wrong kind → `I/server/service.test.ts`
- Number created later → `I/server/service.test.ts`
- Forge down with a copy → `I/server/service.test.ts`
- Forge down without a copy → `I/server/service.test.ts`
- Forge down after a miss → `I/server/service.test.ts`
- Slow forge → `I/server/concurrency.test.ts`
- Slow forge without a copy → `I/server/concurrency.test.ts`
- Lookup of several items → `I/server/service.test.ts`
- Lookup with the wrong kind → `I/server/service.test.ts`
- Close during a read → `I/server/concurrency.test.ts`
- Close while a load waits → `I/server/concurrency.test.ts`
- Load after closing → `I/server/concurrency.test.ts`
- Loaded issue is searchable → `I/server/item-source.test.ts`
- Changed issue → `I/server/item-source.test.ts`
- Load span → `I/server/service.test.ts`

**`mcp-server`**

- Read a current item → `packages/mcp/tests/tools/shared-read.test.ts` (existing)
- Read an item that changed → `packages/mcp/tests/tools/shared-read.test.ts` (existing)
- Malformed reference → `packages/mcp/tests/tools/shared-read.test.ts` (existing)
- Read an issue without a stored copy → `W/composition/forge-items.test.ts`
- Forge down without a copy → `packages/mcp/tests/tools/shared-read.test.ts` and `W/composition/forge-items.test.ts`
- Forge down with an old copy → `W/composition/forge-items.test.ts`

**`references-search`**

- Issue reference names an item → `R/domain/forge-item.test.ts`
- Other ids name no item → `R/domain/forge-item.test.ts`
- Kind prefix filters → `R/server/search.test.ts` (existing)
- Unknown prefix is part of the term → `R/server/search.test.ts` (existing)
- Empty term lists the kind → `R/server/search.test.ts` (existing)
- Short term matches word prefixes → `R/server/search.test.ts` (existing)
- Issues need their prefix → `R/server/search.test.ts`

**`requests`**

- Unresolvable reference is refused by name → `packages/requests/tests/server/commands.test.ts` (existing)
- No resolver call inside a transaction → `packages/requests/tests/server/in-unit.test.ts` (existing)
- Forge down while opening → `packages/requests/tests/server/commands.test.ts`
- Missing evidence is reported first → `packages/requests/tests/server/commands.test.ts`
- Answering does not load → `packages/requests/tests/server/reads.test.ts` and `packages/requests/tests/user/answers.test.ts`
- Claim that could not be checked → `packages/requests/tests/server/commands.test.ts`
- Forge down while revising → `packages/requests/tests/server/commands.test.ts`
- Repeated key while the forge is down → `packages/requests/tests/server/commands.test.ts`

**`ui-chat`**

- Sent chip shows the new state → `J/chat-compose.journey.ts`
- Earlier chip of the same item → `E/chat-live.check.ts` and `W/shared/mutation-cover.test.ts`
- Send with an unreadable forge → `E/forge-refresh.check.ts`
- Unknown project is refused → `E/chat-remote.check.ts` (existing)
- Live stream yields versions only → `E/chat-live.check.ts` (existing)
- Live stream stops on disconnect → `E/chat-live.check.ts` (existing)
- Choose a request → `J/chat-compose.journey.ts` (existing)
- Kind prefix → `J/chat-compose.journey.ts` (existing)
- Escape closes the picker only → `J/chat-compose.journey.ts` (existing)
- Chip removed as a whole → `J/chat-compose.journey.ts` (existing)
- Issue found with its prefix → `J/chat-compose.journey.ts` and `W/chat/picker.test.ts`
- Change card content → `J/chat-read.journey.ts` (existing)
- Widget shows the current state → `J/chat-read.journey.ts` (existing)
- Widget updates live → `E/chat-live.check.ts` (existing)
- Widget of an abandoned change → `J/chat-read.journey.ts` (existing)
- Issue card updates live → `E/chat-live.check.ts`
- Change event does not read the forge → `E/chat-live.check.ts`, updated
- New forge chip is resolved once → `E/chat-live.check.ts`, updated
- One and thirty messages → `E/chat-request-count.check.ts`, updated
- Items without copies cost one refresh → `E/chat-request-count.check.ts`

**`ui-shell-dialogs`**

- Chip without a copy fills in → `E/reference-chips.check.ts`
- Visible page refreshes every minute → `W/references/forge-refresher.test.ts`
- Only fresh copies are shown → `W/references/forge-refresher.test.ts`
- Refresh carries the chips → `E/forge-refresh.check.ts`
- Slow forge does not hold the page → `W/references/references.service.test.ts`
- Unknown project of a refresh → `E/forge-refresh.check.ts`
- Too many items → `W/references/references.schema.test.ts` and `E/forge-refresh.check.ts`
- Hidden page asks nothing → `W/references/forge-refresher.test.ts`
- Page opened in the background → `W/references/forge-refresher.test.ts`
- Failing forge is not asked in a loop → `W/references/forge-refresher.test.ts`
- Return from the forge page → `W/references/forge-refresher.test.ts` and `E/forge-refresh.check.ts`
- Return without having opened a link → `W/references/forge-refresher.test.ts`
- Open pull request chip → `W/references/chip-view.test.ts` and `E/reference-chips.check.ts`, updated
- Closed issue chip → `W/references/chip-view.test.ts` and `E/reference-chips.check.ts`, updated
- Forge unreachable → `W/references/chip-view.test.ts` and `E/reference-chips.check.ts` (existing)
- Merged pull request chip → `W/references/chip-view.test.ts` and `E/reference-chips.check.ts`
- Unknown forge item → `W/references/chip-view.test.ts` and `E/reference-chips.check.ts`
- Chips resolve in one batch → `E/reference-chips.check.ts`, updated
- Resolving reads no forge → `W/references/references.service.test.ts`
- Shared project id schema → `W/shell/project-id.schema.test.ts` (existing)
- Update arrives without polling → `E/live.check.ts` (existing)
- Mutation reconnects live queries → `E/live.check.ts` (existing)
- Disconnect releases the subscription → `E/live.check.ts` (existing)

**`ui-timelines`**

- Small and large timeline → `E/timelines-request-count.check.ts`, updated
