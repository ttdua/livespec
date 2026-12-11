## 1. Harness setup

Blocked by: none

- [x] 1.1 Add the five dev dependencies with `bun add -d --exact` at the latest versions (`e2e` 0.26.1, `@e2e-dev/web` 0.17.2, `@e2e-dev/lightpanda` 0.0.3, `ai` 7.1.4, `@ai-sdk/openai-compatible` 3.0.104); no `playwright`
- [x] 1.2 Add `e2e/model.ts` (env-only model, `CI_MODEL_CALL_FORBIDDEN` under `CI`)
- [x] 1.3 Add `e2e.config.ts` (target `web`, Lightpanda, `127.0.0.1:4410`, dev command with `--strictPort`, `inheritEnv`, cache modes)
- [x] 1.4 Add scripts `test:journeys` and `test:journeys:replay` (create the data dir first) and the `.gitignore` rules `.e2e/*`, `!.e2e/cache/`
- [x] 1.5 Repo tests: pinned dependencies, no `playwright`, ignore rules (`tests/repo/gitignore.test.ts`, `tests/repo/versions.test.ts` or a new `tests/repo/journeys.test.ts`)

## 2. Seed helper and traceability test

Blocked by: 1

- [ ] 2.1 Add `tests/journeys/support/seed.ts` (`seedProject`, `resetFixture` via `browser.evaluate` on the dev fixture remote module, seeding only)
- [ ] 2.2 Add `tests/repo/journeys.test.ts` checking journey titles against living spec scenarios (exists, no duplicates)

## 3. Journeys

Blocked by: 2

- [ ] 3.1 Project navigation journeys (Default view is Changes, Switching views, Unknown project)
- [ ] 3.2 Dialog stack and Breadcrumb journeys (Related item stacks on top, Lower dialogs are inert, Crumbs list the stack, Crumb returns to a dialog)
- [ ] 3.3 Escape and Back journeys (Escape closes only the top, Back closes the top, Closing a deep-linked stack)
- [ ] 3.4 Draft and Deep link journeys (Draft survives closing, Draft survives a reload, Reloading a deep link reopens the stack)
- [ ] 3.5 Record all journeys locally, fix goals or escalate the browser per `design.md` (record the reason there), commit `.e2e/cache/`
- [ ] 3.6 Verify replay: `test:journeys:replay` passes with no model; removing one entry fails with `CI_MODEL_CALL_FORBIDDEN` (restore it)

## 4. CI gate

Blocked by: 1

- [ ] 4.1 Add the `journeys` job to `.github/workflows/ci.yml` (frozen install, Lightpanda pinned with sha256, replay with `CI=1`, failure artifacts, no `E2E_MODEL_*`)
- [ ] 4.2 Extend `tests/repo/ci.test.ts` for the job, its order and the absence of model variables

## 5. Docs and convention

Blocked by: none

- [ ] 5.1 Document commands and the one-journey-per-scenario rule in `AGENTS.md`, with a repo test in `tests/repo/agents-md.test.ts`
- [ ] 5.2 Update `docs/design/workbench/03-change-breakdown.md` (wave 6 list, `web-ui` table, dependants) and the Tests row of `30-platform.md` §1
