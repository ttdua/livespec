## Context

The approach (free port for journeys, env var for Playwright) and the reasons for it are in `brainstorm.md`. This file records the technical choices for building it.

Relevant facts about the installed versions (`e2e` 0.26.1, `@e2e-dev/core` 0.26.1):
- `resolveTargetApp` (`@e2e-dev/core/dist/config/app.js`): an `app.url` with port `0` asks the run for a free loopback port. `{port}` in `app.command.args`, `app.command.env` and `app.readyUrl` expands to that port. The default readiness probe follows the assigned base URL. `reuseExisting` together with port `0` is refused with `INVALID_CONFIG`.
- The cache key field `appIdentity` is `canonicalDigest({ identity, environment })`. `identity` defaults to `origin + basePath` of the declared URL, which is `http://127.0.0.1:4410/` today. Digesting `{ identity: "http://127.0.0.1:4410/", environment: "test" }` gives `afde02fa…`, the value in every committed entry. Without the trailing slash the digest differs (`c86c5a8a…`).

## Goals / Non-Goals

**Goals:**
- Concurrent `test:e2e` and `test:journeys*` runs across worktrees.
- Committed cache entries stay valid byte for byte, and the CI workflow and its default ports stay as they are.

**Non-Goals:**
- Parallel journeys within one run (`workers: 1` stays).
- A free port for Playwright.
- Changing `binary.e2e.ts`, which already uses a free port.

## Decisions

- **Journeys `app` block**: `url: "http://127.0.0.1:0"`, `identity: "http://127.0.0.1:4410/"`, an explicit `environment: "test"` (the loopback default, declared so that the digest test covers it), command args `--port {port} --strictPort`, and no `reuseExisting`. The identity string must include the trailing slash, because that is the normalized form the digest was recorded with. The `app` block moves to `e2e/app.ts` (`export const journeyApp`), and `e2e.config.ts` imports it. Importing `e2e.config.ts` from `bun test` is not possible, because it calls `createModel()` at load time, which throws outside CI without `E2E_MODEL_*`. A repository test imports `journeyApp`, checks its fields, and checks that `sha256(JSON.stringify({ environment, identity }))` (sorted keys, the JCS form for two string fields) equals the `appIdentity` of every `.e2e/cache/*.json` entry. A typo is then caught by `bun run check`, not by a CI replay full of `REPLAY_STALE`. No new dependency is needed.
- **Playwright port helper**: `tests/e2e/support/port.ts` exports `e2ePort(env)`. It returns `4399` when `LIVESPEC_E2E_PORT` is unset or blank, and otherwise parses it as an integer in 1–65535, throwing an `Error` that names the variable for anything else. `playwright.config.ts` builds the command, `webServer.url` and the `dev` project's `baseURL` from it. Workers re-evaluate the config, but they inherit the same env, so they all get the same value. A pure function keeps it unit-testable without loading Playwright. It was chosen over inline parsing because the validation sits at a trust boundary (user env).
- **Tests inherit `baseURL`**: Playwright Test's `browser.newContext()` already applies the project's `use` options, `baseURL` included (`tests/e2e/usage.e2e.ts` relies on this today). So each `browser.newContext({ baseURL: "http://127.0.0.1:4399" })` becomes `browser.newContext()`. The project config stays the single source, and no helper signature changes. A repository test forbids the literal `127.0.0.1:4399` under `tests/e2e/`.
- **Name `LIVESPEC_E2E_PORT`**: it matches the existing `LIVESPEC_E2E_DATA` that `playwright.config.ts` already uses.
- **Journeys get no port env var**: the free port removes the need for one. If someone needs to debug against a running server, that is a separate e2e Army session (`e2e mcp`) and not part of this change.

## Risks / Trade-offs

- [A future e2e Army release changes the identity default or the digest] → the identity is now declared explicitly, so only a change to the digest itself would break the key. That would be a cache schema change, which e2e Army reports as `REPLAY_STALE` with the changed key field.
- [Losing `reuseExisting` makes local journey runs cold-start the dev server every time] → this already happens in CI. Local cost is the dev server startup (seconds), accepted for isolation.
- [A Playwright port collision still fails when two worktrees forget to set the variable] → documented in `AGENTS.md`. `--strictPort` keeps the failure loud rather than silently attaching to another server.

## Migration Plan

None. The defaults reproduce current behaviour, and rollback is a revert.

## Open Questions

None.
