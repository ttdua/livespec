# Verification Report

**Change**: `inputs-remote-ready`
**Verified at**: `2026-12-09 12:49` (UTC)
**Iteration**: `1`
**Verifier**: parent session (fresh `bun run check`, validate, git) plus independent `superspec.verifier` evidence (fresh `bun test packages/inputs packages/contracts`), cross-checked by the parent

---

## 1. Structural Validation (`openspec validate inputs-remote-ready`)

- [x] The command passes for this change

**Result**:

```text
Change 'inputs-remote-ready' is valid   (exit 0)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked (17 of 17; `openspec instructions apply` progress: total 17, complete 17, remaining 0)

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (none)
- [x] RENAMED: not applicable (none)

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| inputs / List Inputs of a scope | ADDED | Pass | `packages/inputs/src/server/input-queue.ts:29-71` (span `inputs.list` :61); `packages/inputs/src/store/input-repository.ts:107-117` (`listByProject`, one query) |
| inputs / List routing records | ADDED | Pass | `packages/inputs/src/server/routing-log.ts:104-108` (span `routing.list`); `packages/inputs/src/store/routing-repository.ts:84-108` (`findMany`, records + redirects queries) |
| inputs / Input state events | ADDED | Pass | `packages/inputs/src/server/input-events.ts:6-13`; `acknowledge.ts:20-23`, `deliver.ts:96`, `read-tracking.ts:54`, `transfer.ts:52` |
| inputs / Input events leave the session step first | ADDED | Pass | `deliver.ts:33-36` (publish in `finally` after `chains.run`), `transfer.ts:36-38`, `read-tracking.ts:24-28`, `input-delivery.ts:37-68` (`PendingPublishes`, `settled`) |
| inputs / Routing events | ADDED | Pass | `packages/inputs/src/server/routing-log.ts:39` (builder), `:71-74` (record), `:89-92` (redirect) |
| domain-contracts / Domain event catalog | MODIFIED | Pass | `packages/contracts/src/events/catalog.ts:18,20` (types), `:103-110` (payloads), `:154-155` (`EVENT_TYPE_KEYS`, 28 types) |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` (typecheck, lint, format:check, `bun test`, build), cwd = worktree
**Result**: exit 0; `bun test`: 3181 pass, 0 fail, 381 files. Independent run `bun test packages/inputs packages/contracts`: 406 pass, 0 fail.

| Scenario | Test |
|---|---|
| Catalog is closed and complete | `packages/contracts/src/events/catalog.test.ts:116` |
| Payloads carry their subjects | `catalog.test.ts:215` (typed `samples`) |
| Handlers switch exhaustively | `catalog.test.ts:221` |
| Workflow outcome events | `catalog.test.ts:193` |
| Input and routing events | `catalog.test.ts:150` |
| Session list in one query | `packages/inputs/src/server/input-list.test.ts:29` (`queries.count` = 1 at :42) |
| State filter | `input-list.test.ts:48` |
| Project list | `input-list.test.ts:58` |
| Empty state filter | `input-list.test.ts:67` (`queries.count` = 0 at :72) |
| Twenty messages in two queries | `packages/inputs/src/server/routing-list.test.ts:24` (≤ 2 at :42) |
| Missing records | `routing-list.test.ts:47` |
| Records of another project are not returned | `routing-list.test.ts:55` |
| Lifecycle publishes one event per transition | `packages/inputs/src/server/input-events.test.ts:170` |
| Transfer publishes per moved Input | `input-events.test.ts:138` |
| Refused or repeated changes publish nothing | `input-events.test.ts:16` (acknowledge), `:60` (delivery hands nothing), `:160` (self-transfer) |
| Events follow commit | `input-events.test.ts:51` |
| Handler may deliver again | `input-events.test.ts:78` |
| Record and redirect publish | `packages/inputs/src/server/routing-log.test.ts:118` |
| Refused routing publishes nothing | `routing-log.test.ts:130` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code (D1 `input-queue.ts:66-68`, `input-repository.ts:107`; D2 `routing-repository.ts:84-108`; D3 services above; D4 `input-repository.ts:29,32,58`; D5 `input-delivery.ts:37-68`, `deliver.ts:33-36`; D6 `catalog.ts:103-110`, `domain/values.ts:58`)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md (none), match the code

| Contracts entry | Result | Compared with |
|---|---|---|
| `EventPayloads["input.state-changed"]`, `InputStateChange` | Matched | `catalog.ts:18,103-106` |
| `EventPayloads["message.routed"]`, `RoutedDecision` | Matched | `catalog.ts:20,107-110` |
| `EVENT_TYPES` (28) | Matched | `catalog.ts:154-155`, `catalog.test.ts:116` |
| `InputListScope`, `InputQueue.list`, `InputQueue` type | Matched | `input-queue.ts:22,29-71` |
| `RoutingLog.list`, `RoutingLog` type | Matched | `routing-log.ts:104-108` |
| `InputRepository.listByProject` | Matched | `input-repository.ts:107-117` |
| `RoutingRepository.findMany` | Matched | `routing-repository.ts:84-108` |
| `markRead` / `transfer` return `InputRef[]`, `InputRef` | Matched | `input-repository.ts:29,32,58`, `domain/values.ts:83` |
| `RoutingDeps` | Matched | `routing-log.ts` (`RoutingDeps` with `ids`, `bus`) |
| `PendingPublishes`, `watchReads` | Matched | `input-delivery.ts:37`, `read-tracking.ts:19` |
| `inputStateChanged` | Matched | `input-events.ts:6` |
| testbed `queries` | Matched | `packages/inputs/src/testing.ts:203` |
| `failOnceMarkDelivered(repos, failOnCall = 1)` | Matched | `testing.ts:161-164` |
| apply.md note: list spans use `deps.tracer.span` | Matched | `input-queue.ts:61`, `routing-log.ts:104` |

**Drift warnings** (non-blocking):

- None

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty before this receipt)

**Commit range**: `471b345..a6d6df3` (14 commits), plus this receipt commit

---

## Issues

**CRITICAL**: none

**WARNING**: none

**SUGGESTION**:
- `packages/inputs/src/server/input-events.test.ts:16` and `:160` share the name "Refused or repeated changes publish nothing"; rename the second to "Refused or repeated changes publish nothing (transfer)" so failures are unambiguous.
- `packages/inputs/src/server/input-events.test.ts:78` "Handler may deliver again": the inner delivery finds no queued Input; enqueue a second Input from the handler so the re-entrant call does real work.
- `delivered` before `read` event order relies on I/O timing (deliver publishes after the chain step, the read step may already run); acceptable under the spec, but publish deliveries before releasing the chain if a consumer ever needs strict order.
- `packages/inputs/src/domain/values.ts:58` `Same<>` guard is a runtime constant; a type-only alias would avoid emitted code.
- `packages/inputs/src/server/routing-log.ts:39` `messageRouted` takes full `RoutingDeps`; narrow to `Pick<InputsDeps, "ids" | "clock">` like `inputStateChanged`.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: all six checks pass and fresh tests are green; only non-blocking suggestions remain
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in the worktree to create the finalize artifact, then `/opsx-archive`.
