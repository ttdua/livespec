## 1. Event, reference helper and search rule

Blocked by: none

- [ ] 1.1 Add `forge-item.changed` to the event catalog and to every exhaustive switch (`domain-contracts` › Domain event catalog)
- [ ] 1.2 Name the forge item of a reference in `@livespec/references` and use it in the orchestrator (`references-search` › Forge item of a reference)
- [ ] 1.3 Leave issues and pull requests out of searches without a prefix (`references-search` › Kind prefixes and short queries)

## 2. Read items by number

Blocked by: none

- [ ] 2.1 Add `getItems` to `ForgePort`, the in-memory forge, the contract suite and the fixture forge (`domain-contracts` › ForgePort issues)
- [ ] 2.2 Read GitHub items with GraphQL (`forge-github` › GitHub items by number, GitHub items answer with errors)
- [ ] 2.3 Read Gitea items with bounded REST requests (`forge-gitea` › Gitea items by number)
- [ ] 2.4 Record both contract cassettes again

## 3. The forge items package

Blocked by: 1, 2

- [ ] 3.1 Create the package with its guards, version rule and freshness rule (`forge-items` › Forge items package, Version of a forge item)
- [ ] 3.2 Store copies and misses, and look them up (`forge-items` › Stored copy of a forge item, Looking up stored copies)
- [ ] 3.3 Load items with shared, forced and after-write reads, a limited wait and a close (`forge-items` › Loading forge items, Shared reads, Read after a write, Items the forge does not have, Failed forge reads, Limited wait, Closing the service, Forge item loads are traced)
- [ ] 3.4 Feed the reference index (`forge-items` › Forge items in the reference index)

## 4. Unavailable items in the agent tools and requests

Blocked by: none

- [ ] 4.1 Let `ReferenceReader` answer `unavailable` (`mcp-server` › Item reading tool)
- [ ] 4.2 Load evidence on open and revise, and refuse with `evidence-unavailable` (`requests` › Evidence must resolve)

## 5. Wiring

Blocked by: 3, 4

- [ ] 5.1 Bind the service, its migrations and its item source (`composition-root` › Forge items wiring)
- [ ] 5.2 Load through it in `read_item` and in the evidence resolver (`mcp-server` › Item reading tool; `requests` › Evidence must resolve)
- [ ] 5.3 Force reads after sent messages and changed checks (`composition-root` › Forge items read after events)
- [ ] 5.4 Read items again after the application's own forge writes (`composition-root` › Forge writes read the item again)

## 6. Chips from stored copies

Blocked by: 5

- [ ] 6.1 Resolve forge chips from the copies and show their states (`ui-shell-dialogs` › Forge reference chips, References resolve in one batch)
- [ ] 6.2 Add the `refreshForgeItems` command (`ui-shell-dialogs` › Forge item refresh command, Refused forge item refresh)
- [ ] 6.3 Refresh shown chips every minute and after a return from the forge (`ui-shell-dialogs` › Forge chips are refreshed while shown, Limits of the forge chip refresh, Forge item read again after its page was opened)

## 7. Chat updates and picker

Blocked by: 6

- [ ] 7.1 Refresh forge chips and cards when a copy changes (`ui-chat` › Widgets, Forge chips are not refreshed by livespec events)
- [ ] 7.2 Give issues chosen in the `@` picker the `#` chip (`ui-chat` › Livespec references in the composer)

## 8. Browser tests and documents

Blocked by: 7

- [ ] 8.1 Seed copies and change forge items in the dev fixture
- [ ] 8.2 Update and add technical checks, and record them (`ui-shell-dialogs`, `ui-chat`)
- [ ] 8.3 Add the user journeys and record them (`ui-chat` › Forge items of a sent message, Livespec references in the composer)
- [ ] 8.4 Update the design documents and the forge README
