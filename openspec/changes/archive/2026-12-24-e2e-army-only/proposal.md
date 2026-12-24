## Why

livespec runs two browser test runners: e2e Army for the user journeys and Playwright for the technical checks. Each has its own config, CI job, helpers and data directory scheme. Issue #326 is one cost: every load of `playwright.config.ts` can leave a directory in the system temp folder, and 493 of them (about 407 MB) piled up on one machine in two weeks. The e2e Army beta now records requests across tabs and opens a second isolated session, which the technical checks needed. One runner removes the duplicate upkeep and the cause of #326.

## What Changes

**Test runner**
- From: e2e Army 0.26.1 for journeys, Playwright 1.65.2 for technical checks
- To: e2e Army `0.27.0-beta.0` with `@e2e-dev/web` `0.18.0-beta.0` for both
- Reason: one runner to maintain
- Impact: breaking for contributors. `task e2e:playwright` and `LIVESPEC_E2E_PORT` disappear, and all 221 committed recordings are made again

**User actions in tests**
- From: `agent.act` in journeys, direct clicks and typing in technical checks
- To: `agent.act` in both; a native action needs a listed reason
- Reason: owner decision, one rule for all browser tests
- Impact: technical checks gain recordings under `.e2e/cache/`

**Test run data**
- From: journeys use `.e2e/data`; Playwright, the binary checks and the Chrome profiles use the system temp folder
- To: each group owns one directory in the worktree, emptied before each run, that also serves as its temp folder
- Reason: #326
- Impact: none outside the test tasks

**Removed:** `@playwright/test`, `playwright.config.ts`, the `playwright` CI job, `tests/e2e/support/port.ts`, `tests/repo/e2e-port.test.ts` and the Playwright documentation.

No application behaviour changes. No existing check is dropped: each is moved, or deleted because a journey already asserts everything it asserts.

## Capabilities

### New Capabilities
- `browser-tests`: the rules both groups share (one runner, technical checks, agent-first actions, the native action list, run data in the worktree)

### Modified Capabilities
- `user-journeys`: drops the Playwright suite; new versions, targets and app declaration; seeding names the new API; the failure code of a missing recording; the CI job no longer shares its browser with a `playwright` job
- `ci-pipeline`: task names and the `e2e.yml` jobs
- `repo-scaffold`: strict TypeScript no longer names `playwright.config.ts`; both Playwright port requirements are removed
- `test-determinism`: the quiet window helper no longer takes a Playwright page, and the navigation guard names the `openPage` helper

## Impact

- **Dependencies:** two upgrades and one removal. `playwright-core` stays as a dependency of `@e2e-dev/web`.
- **Tests:** 26 files with 172 test declarations in `tests/e2e`, 26 journey files, `tests/repo` guards.
- **Tooling:** `Taskfile.yml`, `e2e.config.ts`, `e2e/`, `.github/workflows/e2e.yml`, `.oxlintrc.json`, `tsconfig.json`, `.gitignore`.
- **Docs:** `AGENTS.md`, `docs/design/workbench/30-platform.md`, and `scripts/design/briefs.ts` with the briefs generated from it.
- **Release:** `e2e-ok` gates the `pi-acp` release, so a beta defect can block it.
- **Model use:** recording needs `E2E_MODEL_*` locally. CI still uses no model.
