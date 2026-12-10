# Verification Report

**Change**: `usage-remote-ready`
**Verified at**: `2026-12-10 13:30`
**Iteration**: `1`
**Verifier**: parent (fresh commands) + `superspec.verifier` agent (independent evidence, read-only)

---

## 1. Structural Validation (`openspec validate usage-remote-ready`)

- [x] The command passes for this change

```text
Change 'usage-remote-ready' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked (9 of 9, 0 open)

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

| Requirement | Operation | Status | Evidence (file) |
|---|---|---|---|
| Usage records (domain-contracts) | MODIFIED | Pass | `packages/contracts/src/ports/usage/port.ts` (`changeIds`), `fake.ts:40-41`, `packages/usage/src/store/sqlite-usage.ts:56,60` |
| App event catalog (domain-contracts) | MODIFIED | Pass | `packages/contracts/src/events/app-catalog.ts:12,32` |
| Price overrides and aliases (usage-metrics) | MODIFIED | Pass | `packages/usage/src/domain/price-validation.ts`, `domain/issues.ts`, `server/usage-prices.ts`, `server/changed-event.ts` |
| Cost per change, phase and merged change (usage-metrics) | MODIFIED | Pass | `packages/usage/src/server/usage-reports.ts:93` (one `list({ changeIds })` call) |
| Usage settings (usage-metrics) | MODIFIED | Pass | `packages/usage/src/domain/settings.ts`, `server/usage-settings.ts` |

No ADDED, REMOVED or RENAMED requirements.

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` (typecheck, lint, format:check, `bun test`, build), cwd `/Users/naicoi/Projects/oss/livespec.usage-remote-ready`
**Result**: exit 0; `bun test` 3311 pass, 0 fail; build exit 0. Verifier also ran `bun test packages/contracts packages/usage tests/repo`: 630 pass, 0 fail.

| Scenario | Test |
|---|---|
| Records list in time order / by project / by session and time range | `packages/contracts/src/testing/usage.ts` existing contract tests (fake and SQLite) |
| Records filter by many changes | `usage.ts` "filters by many changes" |
| Many changes combine with other filters | `usage.ts` "changeIds with project filter combines with AND", "changeId and changeIds combine with AND" |
| Empty change list matches nothing | `usage.ts` "empty changeIds matches nothing" |
| App payloads | `app-catalog.test.ts` typed `samples` (compile-time) |
| App catalog is closed and complete | `app-catalog.test.ts` ordered list of 4 types |
| App events carry no project / not interchangeable / switch exhaustively | `app-catalog.test.ts` existing typecheck cases |
| Override wins, Alias maps, Aliases followed once, Free model, Removing restores | `prices.test.ts`, `usage-prices.test.ts` existing tests |
| Invalid price is refused | `usage-prices.test.ts` "an invalid price is refused and nothing is stored" |
| Refused price names its fields | `price-validation.test.ts` paths tests; `usage-prices.test.ts:108` |
| Price change is announced | `usage-prices.test.ts:65,78,91` |
| Refused price publishes nothing | `usage-prices.test.ts:108` |
| Cost per merged change / No merged change | `usage-reports.test.ts`, `metrics/*.test.ts` |
| Merged changes are read in one call | `usage-reports.test.ts:148` (20 changes, one `changeIds` call, equality with per-change derivation) |
| Default retention / Stale update / Retention out of range | `usage-settings.test.ts` existing tests |
| Refused retention names its field | `usage-settings.test.ts:51`, `settings.test.ts` |
| Retention change is announced; Refused or unchanged publishes nothing | `usage-settings.test.ts:38` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations in apply.md, match the code

Contracts compared: `UsageQuery`/`UsagePort.list`, `UsageIssue`, `InvalidPrice`, `InvalidUsageSettings`, the three validators, `AppEventPayloads["usage.settings-changed"]`, `APP_EVENT_TYPES` (new type last), `UsageDeps` (`bus`, `ids`; `wire.ts:208-209`), `setupUsage` (`bus`, `ids`): all Pass. Deviation recorded in `apply.md` (guard regex lookbehind, `tests/repo/usage-guard.test.ts:12`): matches the code.

**Drift warnings** (non-blocking): None in contracts.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty before this receipt)

**Commit range**: `361b8cd..6decfcb` (receipt `1c0d6ef`)

---

## Issues

**CRITICAL**: none.

**WARNING**
- The `wire.ts` event bus and id wiring has no container-level test (like `tests/web/composition/compose.test.ts` for forge). Recommendation: add a compose test that a price change reaches a subscriber on the container bus, in a follow-up.
- "App payloads" is covered only by compile-time typing. Recommendation: add one runtime assertion of the sample payload if wanted.

**SUGGESTION**
- Service-level alias refusal asserts only that issues exist, not the `to` path (covered in `price-validation.test.ts`). Tighten with `expect(paths).toContain("to")`.
- `usage-settings.test.ts:38` does not assert that the event comes after the store, unlike the price test. Add a subscriber read.
- Read-then-write comparison in `usage-prices.ts` and `usage-settings.ts` is not atomic; a concurrent identical write may double-publish or skip. Acceptable for a refresh hint.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting: two non-blocking test-coverage warnings (container wiring test, runtime payload assertion), see Issues.
- [ ] FAIL

**Next step**: run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`.
