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
- **Browser.** Start on Lightpanda 1.0.7. Dialog journeys may hit the overlay row of the `e2e-army-browser` table (click through the backdrop, "Lower dialogs are inert"). Apply records first; on an engine failure, after `trace.md` rules out test and model errors, the whole project moves to Obscura, then Chrome headless shell, and the reason is added here under "Browser decision". Until then, no escalation.
- **CI job** `journeys` next to `check`: frozen install, download the pinned Lightpanda linux binary with its sha256 checked, `CI=1 bun run test:journeys:replay`, upload `.e2e/report.json` and `.e2e/results` on failure (`if: failure()`). `ci.test.ts` is parametrised over jobs and asserts the job, its order and the absence of `E2E_MODEL_*`.
- **Traceability.** Each journey test is titled `<Requirement> / <Scenario>`, exactly as in `openspec/specs/ui-shell-dialogs/spec.md`. A repo test (`tests/repo/journeys.test.ts`) fails when a journey title names no scenario of a living spec, or when two journeys name the same scenario. The scenario ↔ journey matrix is in `specs/user-journeys/spec.md` and `plan.md`; no separate matrix file.

## Risks / Trade-offs

- [Lightpanda cannot do a flow] → escalate the whole project one step, record again, commit cache; reason in this design.
- [Cache goes stale on UI change] → `REPLAY_STALE` fails CI; the rule is "record locally, commit cache in the same PR".
- [Model nondeterminism at record time] → rerun record 1–2 times before blaming the engine; goals use visible text.
- [Dev-only fixtures] → seeding helper fails with a clear error when the fixture module is missing.

## Browser decision

Lightpanda 1.0.7 (initial). To be amended during apply if an escalation is needed.
