## Context

`ui-shell-dialogs` is merged. The dev server (`bun run --cwd apps/web dev`) exposes dev-only remote functions in `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts` (`seedProject`, `resetFixture`, ...), which Playwright reaches through `page.evaluate` (`tests/e2e/support/fixture.ts`). Playwright runs on port 4399 with a temp data dir. CI has one job `check` (`.github/workflows/ci.yml`) asserted by `tests/repo/ci.test.ts`. The data dir must exist before the dev server starts.

## Goals / Non-Goals

**Goals:**
- A journey harness that records locally with a model and replays in CI with none.
- Traceable journeys: scenario ↔ journey matrix.
- A convention later changes follow without redesign.

**Non-Goals:**
- Migrating or deleting Playwright; journeys for non-user actors; a model in CI; mobile engines.

## Decisions

- **Seeding** through the dev fixture remote functions from a `beforeEach` helper (`tests/journeys/support/seed.ts`) using `browser.evaluate`, after `app.open('/')`. Alternatives: pre-start data-dir seed (random ids, new store write path) and skipping journeys (drops approved scope). `evaluate` is approved for seeding and reset only; never for UI operations. Seeding is outside `agent.act`, so it is not cached and replay is unaffected. Seeding runs against the dev server only; the compiled binary has no fixtures.
- **Fixed port and data dir.** `app.url` is `http://127.0.0.1:4410` (distinct from Playwright's 4399, so both can run). `app.command` is `bun run --cwd apps/web dev --host 127.0.0.1 --port 4410 --strictPort` with `LIVESPEC_DATA_DIR` passed by name through `inheritEnv`. The `test:journeys*` scripts create the data dir (`mkdir -p` under `.e2e/data`, gitignored with `.e2e/*`) and export it before `e2e run`.
- **Ids in the cache key.** The seeded project id is random per run; it is passed to `agent.act` goals only as a URL path through `app.open`, never as a param, so the cache key stays stable. Journeys open pages with `app.open`, and click paths use visible labels.
- **Browser.** Started on Lightpanda 1.0.7 (final choice: Chrome headless shell, see "Browser decision"). Dialog journeys may hit the overlay row of the `e2e-army-browser` table (click through the backdrop, "Lower dialogs are inert"). Apply records first; on an engine failure, after `trace.md` rules out test and model errors, the whole project moves to Obscura, then Chrome headless shell, and the reason is added here under "Browser decision". Until then, no escalation.
- **CI job** `journeys` next to `check`: frozen install, download the pinned Lightpanda linux binary with its sha256 checked, `CI=1 bun run test:journeys:replay`, upload `.e2e/report.json` and `.e2e/results` on failure (`if: failure()`). `ci.test.ts` is parametrised over jobs and asserts the job, its order and the absence of `E2E_MODEL_*`.
- **Traceability.** Each journey test is titled `<Requirement> / <Scenario>`, exactly as in `openspec/specs/ui-shell-dialogs/spec.md`. A repo test (`tests/repo/journeys.test.ts`) fails when a journey title names no scenario of a living spec, or when two journeys name the same scenario. The scenario ↔ journey matrix is in `specs/user-journeys/spec.md` and `plan.md`; no separate matrix file.

## Risks / Trade-offs

- [Lightpanda cannot do a flow] → escalate the whole project one step, record again, commit cache; reason in this design.
- [Cache goes stale on UI change] → `REPLAY_STALE` fails CI; the rule is "record locally, commit cache in the same PR".
- [Model nondeterminism at record time] → rerun record 1–2 times before blaming the engine; goals use visible text.
- [Dev-only fixtures] → seeding helper fails with a clear error when the fixture module is missing.

## Browser decision

The project runs on **Chrome headless shell 159.0.8154.59** (Chrome for Testing), started by `e2e/chrome-headless.ts` from `CHROME_HEADLESS_SHELL_PATH`. The plan started on Lightpanda 1.0.7 and escalated one step at a time, as `e2e-army-browser` prescribes:

- **Lightpanda 1.0.7** failed "Lower dialogs are inert": its accessibility tree exposes only the top dialog, so the lower dialog cannot be reached (overlay row of the browser table).
- **Obscura 0.2.9** failed "Back closes the top": after Back the URL changed but the DOM still showed two dialogs.
- **Chrome headless shell** passes all 13 journeys on record.

Cache note: a step that leaves the screen unchanged is not saved to the replay cache (`CI_MODEL_CALL_FORBIDDEN` in replay), so such steps are merged into one `agent.act` whose outcome changes the screen (for example closing the dialog); the `expect` after it still proves the scenario.

Known limitation: the lower dialog's inertness is proven indirectly (`inert` attribute read before the act, and focus stays in the top dialog while Tab and Shift+Tab are pressed) because the agent cannot target an inert element: its accessibility tree hides it.

`@e2e-dev/lightpanda` is removed. CI (Task 4) installs Chrome headless shell Stable plus the Linux system libraries it needs, instead of Lightpanda. Playwright (`playwright.config.ts`) uses the same binary, so one browser is installed.
