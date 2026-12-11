# user-journeys Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** User journeys in a real browser with e2e Army, recorded locally and replayed in CI without a model.

**Architecture:** `e2e.config.ts` starts the existing dev server on a fixed loopback port; journeys under `tests/journeys` use `agent.act` and `expect`; seeding calls the dev fixture remote functions in `beforeEach`. CI replays the committed `.e2e/cache/` in a separate job.

**Tech Stack:** Bun, e2e Army (`e2e`, `@e2e-dev/web`, `@e2e-dev/lightpanda`), `ai` 7, `@ai-sdk/openai-compatible`, GitHub Actions.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `test:journeys` script | new | `mkdir -p .e2e/data && LIVESPEC_DATA_DIR=$PWD/.e2e/data e2e run` | yes (CLI) |
| `test:journeys:replay` script | new | same with `CI=1` | yes (CLI) |
| `e2e/model.ts` exports | new | `createModel(): LanguageModel`, `isCI(): boolean` (CI = non-empty, not `0`/`false`) | no |
| `seed` helper | new | `seedProject(browser): Promise<string>`, `resetFixture(browser): Promise<void>` | no |
| Journey title | new | `"<Requirement> / <Scenario>"` as in the living spec | no |
| Config keys | new | target `web`, `app.url` `http://127.0.0.1:4410`, env `LIVESPEC_DATA_DIR` by name | no |
| CI job `journeys` | new | job in `ci.yml` | no |

---

## Task 1: Harness setup — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

Files: `package.json`, `bun.lock`, `e2e/model.ts`, `e2e.config.ts`, `.gitignore`, `tests/repo/journeys.test.ts` (new), `tests/repo/gitignore.test.ts`.

- [ ] **Step 1:** Failing repo tests: exact-pinned five deps present, no `playwright` dep, `.e2e/cache/x` not ignored, `.e2e/report.json` ignored.
- [ ] **Step 2:** `bun add -d --exact e2e@0.26.1 @e2e-dev/web@0.17.2 @e2e-dev/lightpanda@0.0.3 ai@7.1.4 @ai-sdk/openai-compatible@3.0.104`.
- [ ] **Step 3:** Copy `~/.agents/skills/e2e-army-setup/model.ts` to `e2e/model.ts`; write `e2e.config.ts` per the setup skill with `command` from `design.md`.
- [ ] **Step 4:** Add scripts and `.gitignore` lines; run `bun test tests/repo` and `bun run check`.
- [ ] **Step 5:** Commit.

---

## Task 2: Seed helper and traceability test — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** Task 1

Files: `tests/journeys/support/seed.ts` (new), `tests/repo/journeys.test.ts`.

- [ ] **Step 1:** Failing test: parse `openspec/specs/ui-shell-dialogs/spec.md` scenarios; every `*.journey.ts` title must match `<Requirement> / <Scenario>` of a living scenario, none duplicated (fixtures under `tests/repo/fixtures` for the bad cases).
- [ ] **Step 2:** Implement the parsing helper in the test; make it pass with no journeys yet.
- [ ] **Step 3:** Write `seed.ts`: after `app.open('/')`, `browser.evaluate` imports `/src/lib/features/dev-fixture/remote/fixture.remote.ts` and calls `seedProject()` / `resetFixture()` (same module path as `tests/e2e/support/fixture.ts`); throws a clear error if the module is missing. Header comment states the owner approval and the seeding-only limit.
- [ ] **Step 4:** Commit.

---

## Task 3: Journeys — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5, 3.6
**Difficulty:** Hard
**Blocked by:** Task 2

Files: `tests/journeys/project-navigation.journey.ts`, `dialogs.journey.ts`, `escape-back.journey.ts`, `drafts-deep-links.journey.ts` (new), `.e2e/cache/**`, `design.md` (browser decision if escalated), `e2e.config.ts` and a provider file only if escalating.

- [ ] **Step 1:** Per journey: write `beforeEach` (seed/reset), `app.open`, one `agent.act` per user action with visible text, `expect` after each (`toBeVisible`, `toHaveURL`, `toHaveText`, `toHaveValue`). No `agent.assert/waitFor/extract`; no UI operation outside `agent.act`.
- [ ] **Step 2:** `bun run test:journeys tests/journeys/<file>` (needs `E2E_MODEL_*` from the shell; if absent, stop and ask the owner) one file at a time; failures: read `.e2e/results/<test>/trace.md`; rule out test and model errors; rerun record 1–2 times.
- [ ] **Step 3:** Engine failure (for example click through the backdrop in "Lower dialogs are inert"): escalate the whole project one step per `e2e-army-browser`, record the reason in `design.md`, re-record all cache.
- [ ] **Step 4:** Review `.e2e/cache/` for secrets, run `bun run test:journeys:replay` (all replayed, no tokens), remove one entry, confirm `CI_MODEL_CALL_FORBIDDEN`, restore it.
- [ ] **Step 5:** Commit journeys and cache together.

---

## Task 4: CI gate — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** Task 1

Files: `.github/workflows/ci.yml`, `tests/repo/ci.test.ts`.

- [ ] **Step 1:** Failing tests: job `journeys` exists; step order frozen install < Lightpanda install with sha256 check < `test:journeys:replay`; `CI: 1` env; upload step with `if: failure()` for `.e2e/report.json` and `.e2e/results`; no `E2E_MODEL_` text in the workflow. Generalise `Workflow` type to several jobs without breaking the existing `check` tests.
- [ ] **Step 2:** Add the job. Look up the tag (`gh api repos/lightpanda-io/browser/releases/latest`; 1.0.7 at planning) and the real sha256 (`gh api .../releases/tags/<tag> --jq '.assets[]|"\(.name) \(.digest)"'`) of `lightpanda-x86_64-linux`; no placeholders. Set `LIGHTPANDA_PATH`.
- [ ] **Step 3:** Run `bun test tests/repo/ci.test.ts`, commit.

---

## Task 5: Docs and convention — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Easy
**Blocked by:** none

Files: `AGENTS.md`, `tests/repo/agents-md.test.ts`, `docs/design/workbench/03-change-breakdown.md`, `docs/design/workbench/30-platform.md`.

- [ ] **Step 1:** Failing test: `AGENTS.md` mentions `test:journeys`, `test:journeys:replay` and the one-journey-per-scenario rule with committed cache.
- [ ] **Step 2:** Edit `AGENTS.md` (Commands and Conventions).
- [ ] **Step 3:** Edit `03-change-breakdown.md`: add `user-journeys` to the wave 6 list (update the count), a `web-ui` table row (depends on `ui-shell-dialogs`), and add it to the dependencies of every `ui-*` row and `notifications`; edit the Tests row of `30-platform.md` §1 to name e2e Army as the user-journey runner.
- [ ] **Step 4:** `bun run format:check`, commit.

---

## Scenario → test

- Journey names a living scenario → `tests/repo/journeys.test.ts` (title check)
- Actions through the agent, results through expect → review of journey files plus `tests/repo/journeys.test.ts` (forbids `agent.assert`/`waitFor`/`extract` in `tests/journeys`)
- All initial journeys recorded → Task 3 Step 2, `bun run test:journeys` summary
- Seed does not operate the UI → `tests/repo/journeys.test.ts` (seed helper calls only the two fixture functions) and review
- Cache committed, output ignored → `tests/repo/gitignore.test.ts`
- Pinned dependencies → `tests/repo/journeys.test.ts`
- Missing cache entry in replay → Task 3 Step 4 manual run (`CI_MODEL_CALL_FORBIDDEN`)
- Replay without a model → Task 3 Step 4, `bun run test:journeys:replay`
- CI job shape → `tests/repo/ci.test.ts`
- CI job passes without a secret → the CI run on the PR
- Convention documented → `tests/repo/agents-md.test.ts`

### Journey matrix (scenario ↔ journey, file)

| Scenario | Journey file |
|---|---|
| Default view is Changes; Switching views; Unknown project | `project-navigation.journey.ts` |
| Related item stacks on top; Lower dialogs are inert; Crumbs list the stack; Crumb returns to a dialog | `dialogs.journey.ts` |
| Escape closes only the top; Back closes the top; Closing a deep-linked stack | `escape-back.journey.ts` |
| Draft survives closing; Draft survives a reload; Reloading a deep link reopens the stack | `drafts-deep-links.journey.ts` |
