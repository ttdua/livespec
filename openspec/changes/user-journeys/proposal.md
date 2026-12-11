## Why

No suite states the user-facing behaviour of the specs (`WHEN the user …` scenarios) as journeys in a real browser. The Playwright suite checks technical behaviour (live transport, request counts, validation limits, theme, binary) through `page.evaluate` fixtures, not what the user can do. Later `ui-*` changes need a harness and a CI replay gate that every user-facing scenario goes through, without running a model in CI.

## What Changes

- Add e2e Army (`e2e`, `@e2e-dev/web`) for user journeys only: `tests/journeys/**/*.journey.ts`, one journey per spec scenario whose actor is the user, driven by `agent.act`, checked with `expect`.
- Add `e2e.config.ts`, `e2e/model.ts` (env-only model, `CI_MODEL_CALL_FORBIDDEN` under `CI`), scripts `test:journeys` and `test:journeys:replay`, a committed `.e2e/cache/`, and a CI job that replays with `CI=1`.
- Write 13 initial journeys from `ui-shell-dialogs` and commit their recorded cache.
- Seed what the UI cannot create yet through the dev fixture remote functions, called from a `beforeEach` (owner-approved `browser.evaluate`, for seeding and reset only).
- Document the commands and the rule "one journey per user-facing scenario, cache committed in the same PR" in `AGENTS.md`; add `user-journeys` to `03-change-breakdown.md` and name e2e Army in the Tests row of `30-platform.md` §1.
- Playwright (`tests/e2e`, `test:e2e`) is unchanged and not migrated.

## Capabilities

### New Capabilities
- `user-journeys`: the journey harness, traceability from scenarios to journeys, the record/replay rules and the CI replay gate.

### Modified Capabilities

None. No requirement of `ui-shell-dialogs` changes; its scenarios are covered, not altered.

## Impact

- New dev dependencies (exact): `e2e`, `@e2e-dev/web`, `@e2e-dev/lightpanda`, `ai` (major 7), `@ai-sdk/openai-compatible`.
- New files: `e2e.config.ts`, `e2e/model.ts`, `tests/journeys/`, `.e2e/cache/`.
- Changed: `package.json` scripts, `.gitignore`, `.github/workflows/ci.yml`, `tests/repo/ci.test.ts`, `tests/repo/gitignore.test.ts`, `AGENTS.md`, two design docs.
- Depends on merged `ui-shell-dialogs` (#49); unblocks every `ui-*` change and `notifications`.
