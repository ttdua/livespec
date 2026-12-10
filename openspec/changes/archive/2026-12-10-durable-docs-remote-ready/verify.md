# Verification Report

**Change**: `durable-docs-remote-ready`
**Verified at**: `2026-12-10 09:25`
**Iteration**: `1`
**Verifier**: parent agent (inline checks, no delegated evidence)

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
Change 'durable-docs-remote-ready' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked (12 of 12; apply instructions report `all_done`)

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence
- [x] REMOVED: none in this change
- [x] RENAMED: none in this change

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| durable-docs: Open deltas read | ADDED | Pass | `services/durable-docs.ts:113` (`openDeltas`), `services/open-deltas.ts` (`groupOpenDeltas`), `store/docs-repository.ts:110`, `store/in-memory-repository.ts:49`, `ports.ts:13` |
| durable-docs: Draft delta | MODIFIED | Pass | `services/durable-docs.ts` (`writeDelta` publishes only when `result.ok`), `services/change-lifecycle.ts:52` (discard publishes `doc.delta-changed`) |
| durable-docs: Repeated delta writes | MODIFIED | Pass | `services/write-delta.ts` (`touchedBy` lists dropped items) |
| durable-docs: Lock lifetime | MODIFIED | Pass | `services/write-delta.ts` (`hasNewLock`), `services/change-lifecycle.ts:34,52` (released locks publish `doc.locks-changed`) |
| durable-docs: Apply on merge | MODIFIED | Pass | `services/change-lifecycle.ts:34-42` (versions and locks published after commit; refusal publishes nothing); `ApplyResult` unchanged |
| durable-docs: Durable docs storage | MODIFIED | Pass | `store/docs-repository.ts:110` (one select), `store/in-memory-repository.ts:49` |
| domain-contracts: Domain event catalog | MODIFIED | Pass | `packages/contracts/src/events/catalog.ts:113-114,158-159` (30 types) |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun test` (cwd: worktree)
**Result**: exit 0, 3232 pass, 0 fail, 383 files

| Scenario | Test |
|---|---|
| Two open changes in one call | `open-deltas.test.ts` "groups equal delta(c)" |
| Item ids listed | `open-deltas.test.ts` "lists item ids in op order" |
| Applied or discarded change absent | `open-deltas.test.ts` "omits applied and discarded" |
| Other project excluded | `open-deltas.test.ts` "excludes other projects" |
| Base version recorded | existing `write-delta.test.ts` |
| Accepted write publishes one event | `publish.test.ts` "write publishes delta-changed" |
| Discard publishes delta-changed | `publish.test.ts` "discard publishes, empty discard too" |
| Refused write publishes nothing | `publish.test.ts` "refused write publishes nothing" |
| Dropping an own addition publishes its item | `publish.test.ts` "drop publishes item" (+ two cascade tests) |
| New lock publishes locks-changed | `publish.test.ts` "new lock" |
| Rewrite without a new lock publishes none | `publish.test.ts` "rewrite takes no lock" |
| Release publishes locks-changed | `publish.test.ts` "discard publishes, empty discard too" |
| Empty delta releases locks | `apply.test.ts` "Empty delta releases locks" + `publish.test.ts` "empty delta apply publishes locks-changed" |
| Apply publishes after commit | `publish.test.ts` "apply publishes after commit" |
| Refused apply publishes nothing | `publish.test.ts` "refused apply" |
| Open ops read in one query | `repository-contract.ts` "openOps returns a project's ops…", `docs-repository.test.ts` "openOps runs one statement" |
| Docs live signals | `catalog.test.ts` "Docs live signals" |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the recorded deviations, match the code

| Contract | Result |
|---|---|
| `doc.delta-changed`, `doc.locks-changed`, `EVENT_TYPES` (30) | Matched: `catalog.ts:113-114,158-159`, `catalog.test.ts:118,151` |
| `DocsTx.openOps` | Matched: `ports.ts:13` |
| `OpenDelta`, `DurableDocs.openDeltas` | Matched: `open-deltas.ts`, `durable-docs.ts:49,113`, exported at `index.ts:24` |
| `DurableDocsDeps.bus` | Matched: `durable-docs.ts:66`; wired at `wire.ts:371` |
| `WriteOutcome.touched` / `newLocks` | Matched: `write-delta.ts` |
| apply.md Contract deviations | Only a test-harness addition (`bus`, `events`), not a plan contract |

**Drift warnings**: None. Note (not drift): the `locksEvents`/`domainEvent` helpers live in `change-lifecycle.ts`, which the plan did not name; behavior matches design.md.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty)

**Commit range**: `d4172a4..be0cf94` (apply.md records `d4172a4..f43049b` plus the receipt commit)

---

## Overall Decision

- [x] PASS: proceed with `/opsx-continue` to finalize

No CRITICAL, WARNING or SUGGESTION items.

**Next step**: run `/opsx-continue` with the worktree as working directory to create `finalize`, then `/opsx-archive`.
