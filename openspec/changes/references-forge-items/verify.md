# Verification Report

**Change**: `references-forge-items`
**Verified at**: `2026-12-25 07:56`
**Iteration**: `1`
**Verifier**: parent session (all commands of sections 1, 2, 4 and 6), with independent evidence from `superspec.verifier` for sections 3 to 5

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate references-forge-items --strict
Change 'references-forge-items' is valid
exit 0
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

`openspec instructions apply --json` reports 26 of 26 complete.

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable, the change removes none
- [x] RENAMED: not applicable, the change renames none

The verifier read the code for each row. The parent checked that every cited file and line exists and read a sample of them (evidence admission, loading, search rule, chat refresh).

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| `composition-root` › Forge items wiring | ADDED | Pass | `apps/web/src/lib/server/composition/wire-forge-items.ts:66-102`, `wire.ts:359`, `compose.ts:233` |
| `composition-root` › Forge items read after events | ADDED | Pass | `apps/web/src/lib/server/composition/forge-items-adapters.ts:89-102`, `compose.ts:380` |
| `composition-root` › Forge writes read the item again | ADDED | Pass | `apps/web/src/lib/server/composition/watched-project-forge.ts:16-66`, `wire-forge-items.ts:49-58` |
| `domain-contracts` › Domain event catalog | MODIFIED | Pass | `packages/contracts/src/events/catalog.ts:173,242` (see W1) |
| `domain-contracts` › ForgePort issues | MODIFIED | Pass | `packages/contracts/src/ports/forge/port.ts:115`, `packages/contracts/tests/ports/forge/fake.ts:166` |
| `forge-gitea` › Gitea items by number | ADDED | Pass | `packages/forge/src/gitea/items.ts:37-65` |
| `forge-github` › GitHub items by number | ADDED | Pass | `packages/forge/src/github/items.ts:75-88`, `http.ts:85,177` |
| `forge-github` › GitHub items answer with errors | ADDED | Pass | `packages/forge/src/github/graphql.ts:19-37`, `items.ts:65` |
| `forge-items` › Forge items package | ADDED | Pass | `packages/forge-items/package.json:10-15`, `packages/forge-items/src/domain/forge-item.ts:1-2` |
| `forge-items` › Stored copy of a forge item | ADDED | Pass | `packages/forge-items/src/store/migrations.ts:10`, `server/forge-reader.ts:79-83` |
| `forge-items` › Version of a forge item | ADDED | Pass | `packages/forge-items/src/domain/forge-item.ts:35-49`, `server/forge-reader.ts:84-93` |
| `forge-items` › Loading forge items | ADDED | Pass | `packages/forge-items/src/server/forge-items-service.ts:88-114` |
| `forge-items` › Shared reads | ADDED | Pass | `packages/forge-items/src/server/forge-items-service.ts:66-79` |
| `forge-items` › Read after a write | ADDED | Pass | `packages/forge-items/src/server/forge-items-service.ts:67`, `forge-reader.ts:106-114` |
| `forge-items` › Items the forge does not have | ADDED | Pass | `packages/forge-items/src/server/forge-reader.ts:79-82`, `domain/forge-item.ts:65-72` |
| `forge-items` › Failed forge reads | ADDED | Pass | `packages/forge-items/src/server/forge-reader.ts:45-64,126-131` |
| `forge-items` › Limited wait | ADDED | Pass | `packages/forge-items/src/server/forge-items-service.ts:17,81-85,152` |
| `forge-items` › Looking up stored copies | ADDED | Pass | `packages/forge-items/src/server/forge-items-service.ts:116-130`, `store/forge-item-repository.ts:32-52` |
| `forge-items` › Closing the service | ADDED | Pass | `packages/forge-items/src/server/forge-items-service.ts:161-165`, `running-reads.ts:92-96`, `forge-reader.ts:56` |
| `forge-items` › Forge items in the reference index | ADDED | Pass | `packages/forge-items/src/server/item-source.ts:8-40` |
| `forge-items` › Forge item loads are traced | ADDED | Pass | `packages/forge-items/src/server/forge-items-service.ts:154-158` |
| `mcp-server` › Item reading tool | MODIFIED | Pass | `apps/web/src/lib/server/composition/forge-items-adapters.ts:12-29`, `packages/mcp/src/tools/shared-read.ts:28-36` |
| `references-search` › Forge item of a reference | ADDED | Pass | `packages/references/src/domain/forge-item.ts:12-17` |
| `references-search` › Kind prefixes and short queries | MODIFIED | Pass | `packages/references/src/store/search-queries.ts:46,78-81` |
| `requests` › Evidence must resolve | MODIFIED | Pass | `packages/requests/src/server/admission.ts:13-33`, `commands.ts:42,72` |
| `ui-chat` › Forge items of a sent message | ADDED | Pass | `apps/web/src/lib/server/composition/forge-items-adapters.ts:90-94`, `apps/web/src/lib/features/chat/hooks/use-chat.svelte.ts:106` |
| `ui-chat` › Chat remote functions | MODIFIED | Pass | `apps/web/src/lib/features/chat/remote/chat.remote.ts:38-105`, `apps/web/src/lib/features/references/remote/references.remote.ts:25-46` |
| `ui-chat` › Livespec references in the composer | MODIFIED | Pass | `apps/web/src/lib/features/chat/domain/picker-items.ts` (`refItems`) |
| `ui-chat` › Widget cards | MODIFIED | Pass | `apps/web/src/lib/features/chat/components/widgets/ForgeCard.svelte:19-36` |
| `ui-chat` › Widgets | MODIFIED | Pass | `apps/web/src/lib/features/chat/hooks/use-chat.svelte.ts:46-53,106-111` |
| `ui-chat` › Forge chips are not refreshed by livespec events | MODIFIED | Pass | `apps/web/src/lib/features/chat/hooks/use-chat.svelte.ts:106-110`, `domain/refresh-refs.ts:19-23` |
| `ui-chat` › Chat requests do not grow with content | MODIFIED | Pass | `apps/web/src/lib/features/references/remote/references.remote.ts:32`, `domain/forge-refresher.ts:139-193` |
| `ui-shell-dialogs` › Forge chips are refreshed while shown | ADDED | Pass | `apps/web/src/lib/features/references/domain/forge-refresher.ts:67-97,196-211`, `hooks/use-reference-chip.svelte.ts:45-54` |
| `ui-shell-dialogs` › Forge item refresh command | ADDED | Pass | `apps/web/src/lib/features/references/remote/references.remote.ts:39-46`, `server/references.service.ts:139-145` |
| `ui-shell-dialogs` › Refused forge item refresh | ADDED | Pass | `apps/web/src/lib/features/references/schemas/references.schema.ts:21-26`, `remote/references.remote.ts:43` |
| `ui-shell-dialogs` › Limits of the forge chip refresh | ADDED | Pass | `apps/web/src/lib/features/references/domain/forge-refresher.ts:103-111,126-129,168-173` |
| `ui-shell-dialogs` › Forge item read again after its page was opened | ADDED | Pass | `apps/web/src/lib/features/references/domain/forge-refresher.ts:99-106`, `components/ReferenceChip.svelte` |
| `ui-shell-dialogs` › Forge reference chips | MODIFIED | Pass | `apps/web/src/lib/features/references/domain/chip-view.ts:52-66`, `server/references.service.ts:77-86` |
| `ui-shell-dialogs` › References resolve in one batch | MODIFIED | Pass | `apps/web/src/lib/features/references/remote/references.remote.ts:25-36`, `server/references.service.ts:118-137` |
| `ui-shell-dialogs` › Remote arguments and mutations follow the platform rules | MODIFIED | Pass | `apps/web/src/lib/features/references/schemas/references.schema.ts`, `remote/references.remote.ts:44` |
| `ui-shell-dialogs` › Live data over SSE | MODIFIED | Pass | `apps/web/src/lib/features/chat/server/chat-version.ts`, `apps/web/src/lib/features/references/domain/forge-refresher.ts` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test (143 of 143; W3 and S1 name two whose test proves only part)
- [x] The project test command was run fresh in this step

**Run on**: `0d4578d5`, 07:36 to 07:54

| Test command | Exit | Result |
|---|---|---|
| `LIVESPEC_TEST_WORKERS=4 task check` | 0 | unit tests 9830 pass, 4 skip, 0 fail; lint, Rust and Go tests and web build included |
| `task e2e -- --workers 1` (strict replay) | 0 | technical checks 180 of 180, journeys 178 of 178 |

Paths: `C` = `packages/contracts/tests`, `F` = `packages/forge/tests`, `I` = `packages/forge-items/tests`, `R` = `packages/references/tests`, `W` = `tests/web`, `E` = `tests/e2e`, `J` = `tests/journeys`.

| Scenario | Test |
|---|---|
| `composition-root` › Forge items resolve | `W/composition/forge-items.test.ts` |
| `composition-root` › Late answer after disposal | `W/composition/forge-items.test.ts` |
| `composition-root` › Sent message forces a read | `W/composition/forge-items.test.ts` |
| `composition-root` › Orchestrator message forces nothing | `W/composition/forge-items.test.ts` |
| `composition-root` › Agent gets the forced read | `W/composition/forge-items.test.ts` |
| `composition-root` › Checks changed | `W/composition/forge-items.test.ts` |
| `composition-root` › Merge is shown | `W/composition/forge-items.test.ts` |
| `composition-root` › Unclear outcome is checked | `W/composition/watched-project-forge.test.ts` |
| `composition-root` › Label starts no read | `W/composition/watched-project-forge.test.ts` |
| `domain-contracts` › Catalog is closed and complete | `C/events/catalog.test.ts`, updated |
| `domain-contracts` › Payloads carry their subjects | `C/events/catalog.test.ts`, updated |
| `domain-contracts` › Session activity event | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Handlers switch exhaustively | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Workflow outcome events | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Input and routing events | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Change lifecycle events | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Request round events | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Docs live signals | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Shaping lifecycle events | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Decider event with a tier move | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Project removed event | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Units changed event | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Chat message event | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Reviews changed event | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Scouts changed event | `C/events/catalog.test.ts` (existing) |
| `domain-contracts` › Forge item changed event | `C/events/catalog.test.ts` |
| `domain-contracts` › Created issue reads back | `C/testing/forge.ts` (existing) |
| `domain-contracts` › Labels are added and removed | `C/testing/forge.ts` (existing) |
| `domain-contracts` › Search finds an issue by its title | `C/testing/forge.ts` (existing) |
| `domain-contracts` › Open issues are listed | `C/testing/forge.ts` (existing) |
| `domain-contracts` › Closed issue leaves the open list | `C/testing/forge.ts` (existing) |
| `domain-contracts` › Reachable repositories include the fixture | `C/testing/forge.ts` (existing) |
| `domain-contracts` › Open issues and pull requests are listed together | `C/testing/forge.ts` (existing) |
| `domain-contracts` › Search finds a pull request by its title | `C/testing/forge.ts` (existing) |
| `domain-contracts` › Items are read by number | `C/testing/forge.ts`, run by the fake and both adapters |
| `domain-contracts` › Items of an unknown repository | `C/testing/forge.ts`, run by the fake and both adapters |
| `forge-gitea` › One request per item | `F/gitea/items.test.ts` |
| `forge-gitea` › Unknown number | `F/gitea/items.test.ts` |
| `forge-gitea` › Lost repository | `F/gitea/items.test.ts` |
| `forge-gitea` › Requests in flight are limited | `F/gitea/items.test.ts` |
| `forge-github` › Many items in one request | `F/github/items.test.ts` |
| `forge-github` › More than 50 items | `F/github/items.test.ts` |
| `forge-github` › GitHub Enterprise endpoint | `F/github/items.test.ts` |
| `forge-github` › Unknown number next to known ones | `F/github/items.test.ts` |
| `forge-github` › GraphQL rate limit | `F/github/items.test.ts` |
| `forge-github` › Repository not found | `F/github/items.test.ts` |
| `forge-github` › Other GraphQL errors | `F/github/items.test.ts` |
| `forge-items` › Domain stays pure | `tests/repo/forge-items-guard.test.ts` |
| `forge-items` › Only items asked for are stored | `I/server/service.test.ts` |
| `forge-items` › Item deleted on the forge | `I/server/service.test.ts` |
| `forge-items` › Same number in two projects | `I/store/repository.test.ts` and `I/server/service.test.ts` |
| `forge-items` › Closed issue raises the version | `I/server/service.test.ts` |
| `forge-items` › Unchanged item | `I/server/service.test.ts` |
| `forge-items` › Fresh copy is not read | `I/server/service.test.ts` |
| `forge-items` › Old copy is read again | `I/server/service.test.ts` |
| `forge-items` › Forced read of a fresh copy | `I/server/service.test.ts` |
| `forge-items` › Only what is needed is read | `I/server/service.test.ts` |
| `forge-items` › Two callers, one read | `I/server/concurrency.test.ts` |
| `forge-items` › Reader joins a forced read | `I/server/concurrency.test.ts` |
| `forge-items` › Slow answer from before the merge | `I/server/concurrency.test.ts` |
| `forge-items` › Waiting caller gets the new result | `I/server/concurrency.test.ts` |
| `forge-items` › Replaced while waiting for the store | `I/server/concurrency.test.ts` |
| `forge-items` › Read after a write fails | `I/server/concurrency.test.ts` |
| `forge-items` › Unknown number is not read again at once | `I/server/service.test.ts` |
| `forge-items` › Wrong kind | `I/server/service.test.ts` |
| `forge-items` › Number created later | `I/server/service.test.ts` |
| `forge-items` › Forge down with a copy | `I/server/service.test.ts` |
| `forge-items` › Forge down without a copy | `I/server/service.test.ts` |
| `forge-items` › Forge down after a miss | `I/server/service.test.ts` |
| `forge-items` › Slow forge | `I/server/concurrency.test.ts` |
| `forge-items` › Slow forge without a copy | `I/server/concurrency.test.ts` |
| `forge-items` › Lookup of several items | `I/server/service.test.ts` |
| `forge-items` › Lookup with the wrong kind | `I/server/service.test.ts` |
| `forge-items` › Close during a read | `I/server/concurrency.test.ts` |
| `forge-items` › Close while a load waits | `I/server/concurrency.test.ts` |
| `forge-items` › Load after closing | `I/server/concurrency.test.ts` |
| `forge-items` › Loaded issue is searchable | `I/server/item-source.test.ts` |
| `forge-items` › Changed issue | `I/server/item-source.test.ts` |
| `forge-items` › Load span | `I/server/service.test.ts` |
| `mcp-server` › Read a current item | `packages/mcp/tests/tools/shared-read.test.ts` (existing) |
| `mcp-server` › Read an item that changed | `packages/mcp/tests/tools/shared-read.test.ts` (existing) |
| `mcp-server` › Malformed reference | `packages/mcp/tests/tools/shared-read.test.ts` (existing) |
| `mcp-server` › Read an issue without a stored copy | `W/composition/forge-items.test.ts` |
| `mcp-server` › Forge down without a copy | `packages/mcp/tests/tools/shared-read.test.ts` and `W/composition/forge-items.test.ts` |
| `mcp-server` › Forge down with an old copy | `W/composition/forge-items.test.ts` |
| `references-search` › Issue reference names an item | `R/domain/forge-item.test.ts` |
| `references-search` › Other ids name no item | `R/domain/forge-item.test.ts` |
| `references-search` › Kind prefix filters | `R/server/search.test.ts` (existing) |
| `references-search` › Unknown prefix is part of the term | `R/server/search.test.ts` (existing) |
| `references-search` › Empty term lists the kind | `R/server/search.test.ts` (existing) |
| `references-search` › Short term matches word prefixes | `R/server/search.test.ts` (existing) |
| `references-search` › Issues need their prefix | `R/server/search.test.ts` |
| `requests` › Unresolvable reference is refused by name | `packages/requests/tests/server/commands.test.ts` (existing) |
| `requests` › No resolver call inside a transaction | `packages/requests/tests/server/in-unit.test.ts` (existing) |
| `requests` › Forge down while opening | `packages/requests/tests/server/commands.test.ts` |
| `requests` › Missing evidence is reported first | `packages/requests/tests/server/commands.test.ts` |
| `requests` › Answering does not load | `packages/requests/tests/server/reads.test.ts` and `packages/requests/tests/user/answers.test.ts` |
| `requests` › Claim that could not be checked | `packages/requests/tests/server/commands.test.ts` |
| `requests` › Forge down while revising | `packages/requests/tests/server/commands.test.ts` |
| `requests` › Repeated key while the forge is down | `packages/requests/tests/server/commands.test.ts` |
| `ui-chat` › Sent chip shows the new state | `J/chat-compose.journey.ts` |
| `ui-chat` › Earlier chip of the same item | `E/chat-live.check.ts` and `W/chat/mutation-cover.test.ts` |
| `ui-chat` › Send with an unreadable forge | `E/forge-refresh.check.ts` |
| `ui-chat` › Unknown project is refused | `E/chat-remote.check.ts` (existing) |
| `ui-chat` › Live stream yields versions only | `E/chat-live.check.ts` (existing) |
| `ui-chat` › Live stream stops on disconnect | `E/chat-live.check.ts` (existing) |
| `ui-chat` › Choose a request | `J/chat-compose.journey.ts` (existing) |
| `ui-chat` › Kind prefix | `J/chat-compose.journey.ts` (existing) |
| `ui-chat` › Escape closes the picker only | `J/chat-compose.journey.ts` (existing) |
| `ui-chat` › Chip removed as a whole | `J/chat-compose.journey.ts` (existing) |
| `ui-chat` › Issue found with its prefix | `J/chat-compose.journey.ts` and `W/chat/picker.test.ts` |
| `ui-chat` › Change card content | `J/chat-read.journey.ts` (existing) |
| `ui-chat` › Widget shows the current state | `J/chat-read.journey.ts` (existing) |
| `ui-chat` › Widget updates live | `E/chat-live.check.ts` (existing) |
| `ui-chat` › Widget of an abandoned change | `J/chat-read.journey.ts` (existing) |
| `ui-chat` › Issue card updates live | `E/chat-live.check.ts` |
| `ui-chat` › Change event does not read the forge | `E/chat-live.check.ts`, updated |
| `ui-chat` › New forge chip is resolved once | `E/chat-live.check.ts`, updated |
| `ui-chat` › One and thirty messages | `E/chat-request-count.check.ts`, updated |
| `ui-chat` › Items without copies cost one refresh | `E/chat-request-count.check.ts` |
| `ui-shell-dialogs` › Chip without a copy fills in | `E/reference-chips.check.ts` |
| `ui-shell-dialogs` › Visible page refreshes every minute | `W/references/forge-refresher.test.ts` |
| `ui-shell-dialogs` › Only fresh copies are shown | `W/references/forge-refresher.test.ts` |
| `ui-shell-dialogs` › Refresh carries the chips | `E/forge-refresh.check.ts` |
| `ui-shell-dialogs` › Slow forge does not hold the page | `W/references/references.service.test.ts` |
| `ui-shell-dialogs` › Unknown project of a refresh | `E/forge-refresh.check.ts` |
| `ui-shell-dialogs` › Too many items | `W/references/references.schema.test.ts` |
| `ui-shell-dialogs` › Hidden page asks nothing | `W/references/forge-refresher.test.ts` |
| `ui-shell-dialogs` › Page opened in the background | `W/references/forge-refresher.test.ts` |
| `ui-shell-dialogs` › Failing forge is not asked in a loop | `W/references/forge-refresher.test.ts` |
| `ui-shell-dialogs` › Return from the forge page | `W/references/forge-refresher.test.ts` and `E/forge-refresh.check.ts` |
| `ui-shell-dialogs` › Return without having opened a link | `W/references/forge-refresher.test.ts` |
| `ui-shell-dialogs` › Open pull request chip | `W/references/chip-view.test.ts` and `E/reference-chips.check.ts`, updated |
| `ui-shell-dialogs` › Closed issue chip | `W/references/chip-view.test.ts` and `E/reference-chips.check.ts`, updated |
| `ui-shell-dialogs` › Forge unreachable | `W/references/chip-view.test.ts` and `E/reference-chips.check.ts` (existing) |
| `ui-shell-dialogs` › Merged pull request chip | `W/references/chip-view.test.ts` and `E/reference-chips.check.ts` |
| `ui-shell-dialogs` › Unknown forge item | `W/references/chip-view.test.ts` and `E/reference-chips.check.ts` |
| `ui-shell-dialogs` › Chips resolve in one batch | `E/reference-chips.check.ts`, updated |
| `ui-shell-dialogs` › Resolving reads no forge | `W/references/references.service.test.ts` |
| `ui-shell-dialogs` › Shared project id schema | `W/shell/project-id.schema.test.ts` (existing) |
| `ui-shell-dialogs` › Update arrives without polling | `E/live.check.ts` (existing) |
| `ui-shell-dialogs` › Mutation reconnects live queries | `E/live.check.ts` (existing) |
| `ui-shell-dialogs` › Disconnect releases the subscription | `E/live.check.ts` (existing) |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result |
|---|---|
| D1 new package | Matched (`packages/forge-items`, four allowed dependencies) |
| D2 two tables, gone item keeps copy | Matched (`migrations.ts`, `forge-reader.ts:79-83`) |
| D3 pure version rule, one transaction | Matched (`forge-item.ts:35-49`, `forge-reader.ts:100-114`) |
| D4 read time is the start | Matched (`forge-items-service.ts:71`) |
| D5 three modes, running reads | Matched (`forge-items-service.ts`, `running-reads.ts`) |
| D6 10 s / 2 s | Matched (`forge-items-service.ts:17`, `references.service.ts:18`) |
| D6a close wakes waiters | Matched (`running-reads.ts:92-96`) |
| D7 known/missing/unread | Matched (`forge-item.ts:65-72`, service `:111`) |
| D8 `getItems` per adapter | Matched (`github/items.ts`, `graphql.ts`, `gitea/items.ts`) |
| D9 chips read copies | Matched (`references.service.ts:118-137`) |
| D10 no new stream, `forge` counter | Matched (`chat-version.ts`, `use-chat.svelte.ts`, `coalesced.ts`) |
| D10a keep `forge` baseline | Matched (`version-follower.ts:42-45`) |
| D11 one refresher | Matched; adds a 30 s send limit the design does not name (S3) |
| D12 watched project forge | Matched (`watched-project-forge.ts`, `wire-forge-items.ts`) |
| D13 message and checks events | Matched (`forge-items-adapters.ts:89-102`) |
| D14 evidence loaded on open/revise only | Matched (`admission.ts`, `reads.ts`) |
| D15 `unavailable` reader | Matched (`forge-items-adapters.ts:12-29`) |
| D16 9 digits | Matched (`references/src/domain/forge-item.ts`, `references.schema.ts:13`) |

| Contracts entry | Result |
|---|---|
| `ForgeItem`, `ForgePort.getItems`, `forge-item.changed` payload | Matched (`port.ts`, `catalog.ts`) |
| `ForgeItemRef`, `forgeItemOf`, `MAX_FORGE_ITEM_NUMBER`, `FORGE_ITEM_KINDS` | Matched (`references/src/domain`) |
| `distinctReferences` | Matched (`requests/src/domain/request.ts:49`, root export) |
| `graphqlUrl`, `GithubHttp.graphql`, `GraphqlError` | Matched (`github/http.ts`, `graphql.ts`) |
| `ForgeItemCopy`, `applyRead`, `isDue`, answer, lookup, `LoadMode` | Matched (`forge-item.ts`) |
| `ForgeItemsService`, `ForgeItemsForge`, `createForgeItemsService`, `forgeItemSource` | Matched (`FI/server`, `index.ts`) |
| Tables `forge_items`, `forge_item_misses` | Matched (`migrations.ts`) |
| `ReferenceReader.resolve`, `EvidenceResolver.load`, `RequestErrorCode` | Matched (`mcp/src/ports.ts`, `requests/src`) |
| `watchedProjectForge` | Matched, with the declared `logger` |
| `ForgeItemView`, `refreshForgeItems`, number limit, `ChatVersions` | Matched (`REF`, `CHAT/domain/views.ts`) |
| `ForgeRefresher` | Interface matched; `resolved` also treats an item asked for at least a minute ago as due on first resolve (documented in its JSDoc) |

The three contract deviations of `apply.md` match the code: the `logger` of `watchedProjectForge`, `MAX_FORGE_ITEM_NUMBER` and `distinctReferences`.

**Drift warnings** (non-blocking):

- Design D11 does not name the 30 second limit of a refresh (S3).
- Plan Task 6 builds `forgeNumber` on `forgeItemOf`; the code removed `forgeNumber`, because nothing called it any more.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `95a5937e..0d4578d5` (merge base with `main`: `b16474c6`)

---

## Issues

### CRITICAL

None on this branch.

### WARNING

**W1. The delta of `Domain event catalog` no longer fits `main`.** The verifier rated this critical. It is a warning here, because spec and code agree on this branch and the clash appears only when `main` is merged. It MUST be fixed before archive: `main` added `session.state-changed`, the step `progress` and a scenario to the same requirement, and syncing this delta as written would delete them.
Fix: after merging `main`, rewrite the delta from its text with both events (51 types) and update `packages/contracts/tests/events/catalog.test.ts`. The other modified requirements are the same on `main` as at the merge base.

**W2. Merging `main` (`f244b67b`) conflicts in six files**, not the four that `apply.md` names: `compose.ts`, `events/catalog.ts`, `catalog.test.ts`, `requests/src/server/reads.ts`, `tests/e2e/support/chat-seed.ts` and `tests/repo/native-actions.json`.
Fix: resolve all six and run `task check` and `task e2e` again. The results above do not cover the merged code, including the new timeline dialogs, which also show forge chips.

**W3. `Too many items` is proven only for the schema.** The scenario says status 400 and no forge read (`tests/web/references/references.schema.test.ts:19`).
Fix: call `refreshForgeItems` with 101 items in `tests/e2e/forge-refresh.check.ts`, next to `Unknown project of a refresh`; expect 400 and unchanged `forgeReads`.

### SUGGESTION

- **S1.** `Slow forge does not hold the page` checks only that 2 000 ms reaches a fake `load`. Add a case over the real service with manual timers.
- **S2.** `Change event does not read the forge` (`tests/e2e/chat-live.check.ts`) would still pass if the chat resolved forge chips again. Count `resolveForgeItem` requests there too.
- **S3.** Add the 30 second limit of a refresh to design D11.

### Tracked elsewhere

- #404: a hanging `gh` command. It blocks every forge call of the connection until a restart, not only the item being read as `apply.md` says.
- #405: a chip just sent reads as `changed`, because pickers cite version 1.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 and W2 must be resolved with the merge of `main`, before the pull request; W3 is a missing test for behaviour that the code has
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact. Before the pull request: merge `main`, fix W1 to W3, and run `task check` and `task e2e` again.
