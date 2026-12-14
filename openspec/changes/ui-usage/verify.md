# Verification Report

**Change**: `ui-usage`
**Verified at**: `2026-12-14 12:52`
**Iteration**: `1`
**Verifier**: parent session (fresh test runs, contract spot checks) + `superspec.verifier` (independent evidence for checks 1–5)

---

## 1. Structural Validation (`openspec validate ui-usage`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate ui-usage   (cwd livespec.ui-usage, exit 0)
Change 'ui-usage' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

29 ticked, 0 open (`grep -c '^- \[x\]'` = 29, `'^- \[ \]'` = 0; `openspec instructions apply` progress 29/29).

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: none in the delta specs (Not applicable)
- [x] RENAMED: none in the delta specs (Not applicable)

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| Usage page | ADDED | Pass | `apps/web/src/routes/usage/+page.svelte`, `features/usage/components/UsagePage.svelte`; home link `apps/web/src/routes/+page.svelte:7` |
| Usage page state in the URL | ADDED | Pass | `features/usage/domain/page-state.ts:49,62`; `hooks/use-usage-page.svelte.ts:38,93` |
| Stacked daily chart | ADDED | Pass | `features/usage/domain/chart-layout.ts:54`; `components/StackedDailyChart.svelte` |
| Unpriced usage is labelled | ADDED | Pass | `features/usage/domain/format.ts:29,45` |
| Usage filters | ADDED | Pass | `server/costs-query.service.ts:8`, `server/query-filters.ts:15`, `server/scopes.service.ts:12`; `components/UsageFilters.svelte` |
| Breakdown view | ADDED | Pass | `components/BreakdownTable.svelte`; `packages/usage/src/domain/aggregate.ts:69-74` |
| Workflow metrics | ADDED | Pass | `server/workflow.service.ts:27-32,51`; `domain/metric-groups.ts`; `components/WorkflowMetricsPanel.svelte` |
| Price settings | ADDED | Pass | `remote/prices.remote.ts:17,26,32,37,43`; `hooks/use-price-forms.svelte.ts:49,58`; `components/PriceSettings.svelte` |
| Retention setting | ADDED | Pass | `remote/usage-settings.remote.ts:8,10`; `schemas/retention.schema.ts`; `components/RetentionSetting.svelte` |
| Batched per-change cost | ADDED | Pass | `remote/usage.remote.ts:48-56` (`query.batch`); `server/change-costs.service.ts:15,49-59` |
| Cost group | ADDED | Pass | `features/usage/index.ts`; `components/CostGroup.svelte`; host `features/dev-fixture/components/FixtureMain.svelte` |
| Usage page requests are fixed | ADDED | Pass | `server/change-costs.service.ts:55-59`; `remote/usage.remote.ts:24-64` |
| Domain errors map to remote errors | ADDED | Pass | `apps/web/src/lib/server/remote/domain-error.ts:5,10-29` |
| Usage remote functions follow the platform rules | ADDED | Pass | `remote/usage.remote.ts:24,32,44,48,58` (Valibot schema on every argument, request scope) |
| Usage aggregates (usage-metrics) | MODIFIED | Pass | `packages/usage/src/domain/aggregate.ts:45,88-101`; `group-key.ts:13,58`; `server/usage-reports.ts` (`stackBy`) |
| Journeys cover user scenarios (user-journeys) | MODIFIED | Pass | `tests/repo/journeys-check.ts:21-24` |
| Seeding outside the agent (user-journeys) | MODIFIED | Pass | `tests/repo/journeys-check.ts` (`SEED_ALLOWED` with `seedUsage`); `features/dev-fixture/remote/fixture.remote.ts:78,81` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test (51 of 51: ui-usage 36, usage-metrics 10, user-journeys 5)
- [x] The project test command was run fresh in this step

**Test command** (cwd `livespec.ui-usage`, `CHROME_HEADLESS_SHELL_PATH` = Chrome for Testing 159.0.8154.59):
- `bun run check` → exit 0; `Ran 5126 tests across 567 files`, 5126 pass, 0 fail; svelte-check 0 errors, 0 warnings; build ok.
- `bun run test:e2e` → exit 0; 54 passed.
- `bun run test:journeys:replay` → exit 3, infrastructure error `APP_ALREADY_RUNNING` (0 of 34 run): port 4410 was held by another worktree's dev server (`livespec.ui-connections-projects`, `vite dev --port 4410`). Re-run fresh with the same command line on a free port (temporary config: port 4412, `app.identity` `http://127.0.0.1:4410/` so cache keys are unchanged, `CI=1`, no model variables; config removed afterwards) → exit 0; 9 files, 34 tests passed, 30 cache entries replayed.

**Result**: all green (unit/repo 5126 pass; e2e 54 passed; journeys 34 passed, 30 replayed).

| Scenario | Test |
|---|---|
| ui-usage user scenarios (20: Usage page ×3, Stacked daily chart / Totals equal the sum of the chart, Unpriced model is labelled, Usage filters ×3, Breakdown view ×2, Metrics follow the window, Price settings ×6, Retention ×2, Cost group ×2) | `tests/journeys/usage-{page,filters,prices,retention,cost-group}.journey.ts`, titles `<Requirement> / <Scenario>` |
| State survives a reload; Malformed filter is ignored | `tests/web/usage/page-state.test.ts`; `tests/e2e/usage.e2e.ts:52,65` |
| Cost bar split by provider | `tests/web/usage/chart-layout.test.ts:31` |
| Partial total; No merged change | `tests/web/usage/format.test.ts:12,38`; `metric-groups.test.ts:32` |
| Every metric group is shown; Stale retention form; Unknown time zone | `tests/e2e/usage.e2e.ts:81,20` and time-zone test |
| Tier mix against the project mode | `tests/web/usage/workflow.service.test.ts:19` |
| One service call per project; Change without usage | `tests/web/usage/change-costs.service.test.ts:36,52` |
| List cost does not grow with rows; One and twenty days of usage | `tests/e2e/usage-request-count.e2e.ts:12,33` |
| Issues keep their paths | `tests/web/remote/domain-error.test.ts:31` |
| Usage calls are traced | `tests/web/telemetry/remote-trace.test.ts:233` |
| usage-metrics (10) | `packages/usage/src/domain/aggregate.test.ts:32,44,61,70,157,167,198`; `aggregate-sum.test.ts:146,162`; `server/usage-reports.test.ts:35,193` |
| user-journeys (5) | `tests/repo/journeys.test.ts:67,77` and the journey checker tests |

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code (one stale decision, see warnings)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

Matched (files compared): D1 `aggregate.ts:74,88`; D2 `group-key.ts:13,58`; D5 `workflow.service.ts:27-28`; D6 `change-costs.service.ts:55-59`, `usage.remote.ts:48`; D9 `domain-error.ts:5,20-29`; D11 `fixture.remote.ts:78`; D12 `journeys-check.ts:21-24`; D14 `routes/+page.svelte:7`. Contracts: `aggregate` with `stackBy`, `UsageRow`, `getChangeCost` batch, `ChangeCost` invalid variant (`change-costs.service.ts:15`), `errorFromDomain` default 500 (`domain-error.ts:5`), `retentionFormSchema` (`expectedVersion` integer ≥ 1, `retentionDays` number, `schemas/retention.schema.ts`), `seedUsage` shape.
Contract deviations (apply.md): `costsQuery`/`filterIds` (`costs-query.service.ts:8`, `query-filters.ts:15`) matched; `workflowQuery`/`changeCosts`/`changeCostBreakdown` return `Result` + `ProjectModes` (`workflow.service.ts:32,51`, `change-costs.service.ts:53`) matched; `scopesArgSchema` matched; `parsePageState` (`ParamSource = Pick<URLSearchParams, "get">`, `page-state.ts:35,49`) matched; row forms `form.for(id)` (`use-price-forms.svelte.ts:49,58`) matched; `measureRequests(browser, setup, opts)` (`tests/e2e/support/request-count.ts:20-24`) matched; `rc-rel${n}` targets (`usage-seed.ts:257`) matched.

**Drift warnings** (non-blocking):

- design.md D10 still states `measureRequests(browser, { path, ready, serviceCalls })`; code and the recorded deviation use `measureRequests(browser, setup, opts)`.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` → 0 lines before this receipt)

**Commit range**: `1811f34b..4a02322b`

---

## Issues

**CRITICAL**: none.

**WARNING**
- design.md D10 is stale against the implemented `measureRequests` signature. Recommendation: update D10 to `measureRequests(browser, setup, { path, ready, serviceCalls })` before archive.
- `bun run test:journeys:replay` fails with `APP_ALREADY_RUNNING` whenever another worktree's dev server holds port 4410 (CI is unaffected; locally several worktrees use the same port). Recommendation: stop other journey dev servers before replaying locally, or open a follow-up to give `e2e.config.ts` a per-worktree port with a fixed `app.identity`.

**SUGGESTION**
- Name in plan.md the checker fixture that covers "Actions through the agent, results through expect" and "Seed does not operate the UI" (today mapped to the checker as a whole).

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: one stale design decision (D10) and a local port conflict for journey replay; no CRITICAL item, fresh tests green.
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` with `livespec.ui-usage` as the working directory to create the finalize artifact, then `/opsx-archive`.
