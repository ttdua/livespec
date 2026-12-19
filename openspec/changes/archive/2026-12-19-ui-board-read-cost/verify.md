# Verification Report

**Change**: `ui-board-read-cost`
**Verified at**: `2026-12-19 16:55`
**Iteration**: `2`
**Verifier**: parent session (Claude Opus 5.5) with independent evidence from `superspec.verifier`. Each claim below rests on a run made in this invocation.

---

## 1. Structural Validation (`openspec validate ui-board-read-cost`)

- [x] The command passes for this change

**Result**:

```text
Change 'ui-board-read-cost' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 12 of 12 (`openspec instructions apply` progress `{"total":12,"complete":12,"remaining":0}`)

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (no REMOVED requirement)
- [x] RENAMED: not applicable

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| workflow-packs › Pinned flows read | ADDED | Pass | `packages/packs/src/server/packs-service.ts:55-60` dedupes the ids and makes one repo call. `packages/packs/src/store/pack-repository.ts:41-49` returns `[]` without a query, otherwise runs one `select id, number, manifest … where id in` (no `skills`). Fake: `packages/packs/src/fakes/repositories.ts:32`. Port: `packages/packs/src/server/ports.ts:7,21` |
| workflow-packs › Traced pack commands | MODIFIED | Pass | `packages/packs/src/server/packs-service.ts:57`: span `packs.flows`, attribute `pack.versions` = distinct id count |
| shaping › Change issues read | MODIFIED | Pass | `packages/shapings/src/server/reads.ts:99-102` reads only `repo.changeIssues`. `packages/shapings/src/store/shaping-repository.ts:222-234` is one query on `shaping_change_issue`. `packages/shapings/src/server/approve.ts:156` writes in the approval unit through `Prepared.write` |
| shaping › Shapings persistence | MODIFIED | Pass | `packages/shapings/src/store/schema.ts:73,86`; migration `202612310000_shapings_change_issues` with the SQL backfill at `packages/shapings/src/store/migrations.ts:96-130`; `addChangeIssues` with on-conflict-do-nothing at `shaping-repository.ts:211`; fake at `packages/shapings/src/fakes/repository.ts:126,133` |
| ui-board › Board read | MODIFIED | Pass | `apps/web/src/lib/features/board/server/board.service.ts:19` (`Pick<PacksService, "flows">`), `:32-48` (`readChangesWithFlows` chains `flows(pinnedVersionIds(rows))` on `listChanges`; the other reads run concurrently). `apps/web/src/lib/features/board/domain/phase-order.ts:14-16,46` (`pinnedVersionIds` shares the `openStarted` filter) |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` (typecheck, lint, format:check, test, build), cwd = worktree
**Result**: exit 0; `bun test` 7710 pass, 0 fail (7714 tests across 821 files, 595.91s); web build exit 0.

Also run fresh:
- `bun run test:journeys:replay` (`CHROME_HEADLESS_SHELL_PATH` = Chrome for Testing 159.0.8154.59): exit 0, 26 files, 171/171 pass, 218 replayed, including every `board-changes` and `board-shapings` journey. The first attempt failed in the script's `rm -rf .e2e/data` step, before any test ran (see Issues).
- Verifier's focused run: `bun test packages/packs packages/shapings tests/web/board tests/web/dev-fixture tests/web/composition`: 807 pass, 0 fail, 82 files.

| Scenario | Test |
|---|---|
| ui-board › One and twenty rows | `tests/web/board/board-service.test.ts:98`; request-count journeys `tests/journeys/board-changes.journey.ts` and `board-shapings.journey.ts` |
| ui-board › Unknown project | `tests/e2e/board-actions.e2e.ts:42` (unchanged; see Issues: not run in this step) |
| ui-board › Packs read names only the pinned versions | `tests/web/board/board-service.test.ts:141` (no-started-change case `:159`) |
| workflow-packs › Flows of the given versions | `packages/packs/src/server/packs-service.test.ts:368`; contract `packages/packs/src/testing/repository-contract.ts:131` |
| workflow-packs › Unknown version is absent | `packs-service.test.ts:384`; contract `repository-contract.ts:149` |
| workflow-packs › One query for any number of versions | `packs-service.test.ts:389`; SQLite no-query check in `packages/packs/src/store/repositories.test.ts` "flows of no id makes no query" |
| workflow-packs › Install is traced | `packs-service.test.ts:262` |
| workflow-packs › Pinned flows read is traced | `packs-service.test.ts:421` |
| shaping › Created and amended changes carry their issues | `packages/shapings/src/server/reads.test.ts:158` |
| shaping › Two Shapings cover one change | `reads.test.ts:182` |
| shaping › Open and declined Shapings do not count | `reads.test.ts:198` |
| shaping › Fixed number of queries | `reads.test.ts:234` |
| shaping › Refused approval records no change issues | `reads.test.ts:209` |
| shaping › Read does not parse briefs | `reads.test.ts:221` |
| shaping › Restart keeps the Shaping | `packages/shapings/src/server/commands.test.ts:604` |
| shaping › Rollback publishes nothing | `commands.test.ts:640` |
| shaping › Every command writes in one transaction | `commands.test.ts:670` (`changeIssues` in `stateOf` `:660`) |
| shaping › Existing approvals are backfilled | `packages/shapings/src/store/migrations.test.ts:101` (also compared with `issuesByChange`) |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code. D1–D5 all match; evidence is in section 3.
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Contract | Result | Compared with |
|---|---|---|
| `PinnedFlow` (packs) | matched | `packages/packs/src/server/ports.ts:7`; re-exported by `apps/web/src/lib/features/board/domain/phase-order.ts:4` |
| `PackRepository.flows` | matched | `pack-repository.ts:41-49`, `fakes/repositories.ts:32` |
| `PacksService.flows` | matched against the recorded deviation (`tracer.span`, not `traced`) | `packs-service.ts:55-60` |
| `clearBoardData` table list | matched | `apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts:39` |
| `ShapingChangeIssueTable` | matched | `packages/shapings/src/store/schema.ts:73,86` |
| migration `202612310000_shapings_change_issues` | matched | `migrations.ts:96-130` |
| `ShapingRepository.addChangeIssues` / `changeIssues` | matched | `ports.ts`, `shaping-repository.ts:211,222`, `fakes/repository.ts:126,133` |
| `ShapingRepository.approvedBriefs` removed | matched | no reference left in `*.ts` |
| `pinnedVersionIds` | matched | `phase-order.ts:14-16` |
| `BoardServiceDeps.packs` | matched | `board.service.ts:19` |

**Drift warnings** (non-blocking): none.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` is empty)

**Commit range**: `5d2e14dd..a20851aa` (11 commits; apply.md records `5d2e14dd..dc888763`, and `a20851aa` only pins that range in apply.md) plus this receipt commit.

---

## Issues

**CRITICAL**: none.

**WARNING**:
- `bun run test:journeys:replay` fails on a second run in the same checkout, before any test runs. The script starts with `rm -rf .e2e/data`, and the skill snapshots that the previous run left in `.e2e/data/skills/v/*` are read-only (`555`), so `rm` gets "Permission denied". The script dates from `bc72e024` (#253), so this change did not cause it. The fresh run here passed after `chmod -R u+w .e2e/data`. Recommendation: open a separate issue and make the script run `chmod -R u+w .e2e/data 2>/dev/null;` before `rm -rf`, or have the skill store write snapshots user-writable. Do not fix it in this change.

**SUGGESTION**:
- `createAcpProbe` (`packages/model-pools/src/adapters/acp-probe/acp-probe.test.ts`) failed intermittently during apply but passed in this fresh full run. Recommendation: track it in a `model-pools` issue if it fails again.
- `tests/e2e/board-actions.e2e.ts` ("Unknown project") was not run in this step. It covers an unchanged requirement, `getBoard` itself did not change its 404 path, and `bun run test:e2e` serves on port 4399. Recommendation: CI runs it on the PR.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed. The only warning is the pre-existing journeys replay rerun defect, which is outside this change's scope.
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` with the worktree as the working directory to create the finalize artifact, then `/opsx-archive`.
