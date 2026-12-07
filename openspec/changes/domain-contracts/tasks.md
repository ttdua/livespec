## 1. Package scaffold, shared kernel and guard

Blocked by: none

- [x] 1.1 Create `packages/contracts` (`package.json` with root export, no `dependencies`) and run `bun install` so `bun.lock` gains the workspace
- [x] 1.2 `kernel/result.ts` and `kernel/errors.ts`: `Result`, `ok`, `err`, `DomainError`, `domainError` with tests
- [x] 1.3 `kernel/ids.ts`: id kinds, branded `Id<K>` aliases and `parseId` with tests (valid, empty, whitespace, control character, 201 characters, kind mixing via `@ts-expect-error`)
- [x] 1.4 `kernel/values.ts`: every value set, `isOneOf`, `CAPABILITY_TAGS`, `OPERATING_TRAITS`, `NEED_WEIGHTS`, `TagNeed` with tests pinning exact lists and order
- [x] 1.5 `kernel/records.ts`: `TokenUsage`, `addUsage`, `RepoRef`, `ModelRef`, `sameModel` with tests
- [x] 1.6 `src/index.ts` re-exporting the kernel
- [x] 1.7 `tests/repo/contracts-guard.test.ts`: no `dependencies`, foreign imports, `bun:test` outside `testing/` and tests, ambient time, randomness and `Bun.` outside `system/`

## 2. Clock and IdGenerator

Blocked by: 1

- [x] 2.1 `ports/clock/port.ts`, `ports/id-generator/port.ts` interfaces
- [x] 2.2 `testing/clock.ts` and `testing/id-generator.ts` contract suites
- [x] 2.3 `ManualClock` and `SequentialIdGenerator` fakes passing their suites plus fake-specific tests
- [x] 2.4 `system/clock.ts` (`systemClock`) and `system/id-generator.ts` (`systemIdGenerator`) passing the same suites

## 3. Domain events and EventBus

Blocked by: 1

- [x] 3.1 `events/catalog.ts`: payload map, `DomainEvent`, `EventOf`, `EVENT_TYPES` with tests (19 types, exhaustive switch via `@ts-expect-error`)
- [x] 3.2 `events/port.ts`: `EventBus`, `EventHandler`, `PublishReport`
- [x] 3.3 `testing/event-bus.ts` contract suite (order, filter, wildcard, unsubscribe, failure isolation)
- [x] 3.4 `InMemoryEventBus` fake passing the suite, recording published events

## 4. ForgePort

Blocked by: 1, 2

- [x] 4.1 `ports/forge/port.ts`: forge types, `ForgePort`, `withMarker`
- [x] 4.2 `testing/forge.ts` contract suite (issues, labels, search with settle retry, comments, pull requests, checks, squash merge, marker, not-found)
- [x] 4.3 `InMemoryForge` fake composed of an issue store and a pull request store, with hooks (`addRepository`, `setBranchHead`, `setChecks`, `failNext`), passing the suite plus hook tests

## 5. GitPort

Blocked by: 1, 2

- [x] 5.1 `ports/git/port.ts`: git types and `GitPort`
- [x] 5.2 `testing/git.ts` contract suite (clone, config, excludes, fetch, worktrees, status, commit, ancestry, merge, conflict, fast-forward, push, rejected push, dirty removal, unknown ref)
- [x] 5.3 `InMemoryGit` snapshot fake composed of a commit graph, a pure tree merge, a working tree and a remote registry, with hooks (`createRemote`, `writeFile`, `readFile`), passing the suite

## 6. VerifyPort

Blocked by: 1

- [ ] 6.1 `ports/verify/port.ts`: `VerifyRequest`, `VerifyOutcome`, `VerifyPort`, `OUTPUT_TAIL_BYTES`, `redactAndTail` with tests (redaction before truncation, empty secret ignored, multi-byte boundary)
- [ ] 6.2 `testing/verify.ts` contract suite (green, red, not-found, timeout, cancelled, no-directory, redaction, tail)
- [ ] 6.3 `ScriptedVerify` fake with `addDirectory` and `define` passing the suite

## 7. DeciderPort

Blocked by: 1

- [ ] 7.1 `ports/decider/port.ts`: request and decision types, `DeciderPort`
- [ ] 7.2 `ports/decider/validate.ts`: pure answer validators for the four decisions with tests
- [ ] 7.3 `testing/decider.ts` contract suite driven through a scripted backend
- [ ] 7.4 `ScriptedDecider` fake (`answerNext`, `stallNext`, `failNext`, recorded requests) passing the suite

## 8. AgentSessionPort

Blocked by: 1

- [ ] 8.1 `ports/agent-session/port.ts`: session types, `SessionUpdate`, `AgentSessionPort`
- [ ] 8.2 `testing/agent-session.ts` contract suite (start, steer, idempotent delivery, interrupt, close, resume, effort, not-found, closed, turn usage)
- [ ] 8.3 `ScriptedAgentSession` fake (`finishTurn`, `emit`, `delivered`) passing the suite

## 9. UsagePort

Blocked by: 1

- [ ] 9.1 `ports/usage/port.ts`: `UsageRecord`, `UsageQuery`, `UsagePort`
- [ ] 9.2 `testing/usage.ts` contract suite (order, filters, range bounds, idempotent record, conflict, retention)
- [ ] 9.3 `InMemoryUsage` fake passing the suite

## 10. Entry points and final gate

Blocked by: 2, 3, 4, 5, 6, 7, 8, 9

- [ ] 10.1 Root `src/index.ts` re-exports every port, event and helper; add `fakes`, `testing` and `system` entries and their `exports` in `package.json`
- [ ] 10.2 Add `"@livespec/contracts": "workspace:*"` to the root `devDependencies` (Bun's isolated linker links a workspace only when declared), `bun install`, and add `tests/repo/contracts-entries.test.ts` importing all four entries by package name
- [ ] 10.3 `tests/repo/contracts-broken-fake.test.ts`: a deliberately broken clock run through its suite fails with the named test
- [ ] 10.4 Run `bun run check` green
