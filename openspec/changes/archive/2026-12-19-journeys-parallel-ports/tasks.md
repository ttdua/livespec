## 1. Journeys on a free port with a pinned identity

Blocked by: none

- [x] 1.1 Add repository tests in `tests/repo/journeys.test.ts` for the `web` target's app declaration (`e2e/app.ts`): `url` port `0`, `{port}` and `--strictPort` in the command args, no `reuseExisting`, and an `identity` whose digest equals the `appIdentity` of every `.e2e/cache/*.json` entry
- [x] 1.2 Move the app block into `e2e/app.ts` (`journeyApp`) with `url: "http://127.0.0.1:0"`, `identity: "http://127.0.0.1:4410/"`, `environment: "test"`, `--port {port}`, and no `reuseExisting`; import it in `e2e.config.ts`
- [x] 1.3 Run `bun run test:journeys:replay` and confirm every journey replays from the committed cache with no cache file changed

## 2. Playwright port from LIVESPEC_E2E_PORT

Blocked by: none

- [x] 2.1 Add unit tests for `e2ePort(env)` (default, blank, override, trimmed ` 4500 `, invalid `abc`/`45.5`/`4500x`/`0`/`70000`) and a repository test that no file under `tests/e2e/` contains `127.0.0.1:4399`
- [x] 2.2 Implement `tests/e2e/support/port.ts` and use it in `playwright.config.ts` for the `webServer` command, the `webServer` URL and the `dev` project's `baseURL`
- [x] 2.3 Drop the hardcoded `baseURL` from the eight `browser.newContext` call sites so they inherit the project `baseURL`
- [x] 2.4 Run `bun run test:e2e` with the default port and with `LIVESPEC_E2E_PORT=4500`

## 3. Document the ports and verify in parallel

Blocked by: 1, 2

- [x] 3.1 Add a repository test in `tests/repo/agents-md.test.ts` that `AGENTS.md` names `LIVESPEC_E2E_PORT` and says journeys pick a free port
- [x] 3.2 Document both in `AGENTS.md`
- [x] 3.3 Run `bun run check`, then run `test:e2e` plus `test:journeys:replay` in this worktree at the same time as `LIVESPEC_E2E_PORT=4500 bun run test:e2e` plus `test:journeys:replay` in a second worktree, and record the result
