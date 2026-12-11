## 1. Effort probabilities in domain-contracts

Blocked by: none

- [x] 1.1 Add the optional `probabilities` to `EffortDecision` and validate it (keys equal the offered efforts, finite values 0..1) in `packages/contracts/src/ports/decider/` with failing tests first
- [x] 1.2 Make `ScriptedDecider` and the decider contract suite in `packages/contracts/src/testing/decider.ts` return a copy of the probabilities

## 2. Package scaffold, domain values and entry validation

Blocked by: none

- [x] 2.1 Create `packages/decider-system-one` (package.json with `.`, `./server`, `./fakes`, `./testing` exports, exact versions) and register it as a workspace dependency; run `bun install`
- [x] 2.2 Add `tests/repo` guards: the domain purity guard and an entries test for the package
- [x] 2.3 Define entry, strategy, effort-parameter and decision-record types and the entry validation (`invalid-entry`, `entry-exists`) in `src/domain`

## 3. Effort score, level mapping and re-decision policy

Blocked by: 2

- [x] 3.1 Implement the offerable efforts (`low`…`xhigh` only, restricted to what the model supports), the effort score and the level mapping from cut points, margin and offered levels (pure, tested with the spec's examples)
- [x] 3.2 Implement the parameter validation (`invalid-parameters`) and the seed values
- [x] 3.3 Implement the pure re-decision policy (session kind, trait, milestone, fix round 5, no-op, dedupe key)

## 4. Strategy order and answer walk

Blocked by: 2

- [x] 4.1 Implement the start order for `ordered`, `round-robin` and `random` with an injected index source
- [x] 4.2 Implement the walk over entries (skip disabled, record failed in order, first valid answer final, rules thunk only for session and build-mode)

## 5. System One transport

Blocked by: 2

- [x] 5.1 Implement the wire mapping of the four decisions to System One `choice` and `noul` questions and back, including the request context (work profile, mode target mix, risk signals) and probabilities for effort
- [x] 5.2 Implement the HTTP client (bearer from the injected environment reader, no redirect, no retry, timeout over the body, 256 KB cap, error mapping, no secret in errors) behind `DeciderPort`

## 6. Store, fakes and contract tests

Blocked by: 2, 3

- [x] 6.1 Define the store port and the shared store contract suite (entries, strategy, parameters, decisions, milestone lookup)
- [x] 6.2 Implement the in-memory store in `./fakes` and the scripted transport
- [x] 6.3 Implement the SQLite store and the `deciders` migration set (tables only; `store.seed()` writes the seed rows from `EFFORT_SEED`); run the contract suite against both

## 7. List service, reads, events and tracing

Blocked by: 1, 3, 4, 5, 6

- [x] 7.1 Implement the service for session, effort, build-mode and scoring decisions (restrict offered efforts, pass candidates through unchanged, record, then publish `decider.decided`; failing bus does not fail; failed store fails; concurrent decisions for one milestone make one call)
- [x] 7.2 Implement entry management (add, edit, remove, enable, reorder, set strategy) serialised, and `listDeciders` and `listDecisions`
- [x] 7.3 Add `deciders.<kind>` spans and entry logging without secrets
- [x] 7.4 Run an end-to-end test of the service on the SQLite store with `ScriptedDecider` entries, an in-memory bus and a counting store

## 8. Composition root

Blocked by: 7

- [ ] 8.1 Bind the store, the HTTP client, the environment reader and the service in `apps/web/src/lib/server/composition/` from `AppConfig` without a new config key, and add a composition test
