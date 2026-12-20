# AGENTS.md

Guide for coding agents and contributors working in the livespec monorepo (a Bun workspace for the livespec workbench).

## Commands

- `bun install`: install from the lockfile (use `bun install --frozen-lockfile` in CI)
- `bun run check`: the full gate, stops at the first failing step:
  1. `bun run typecheck`: root `tsc` plus `svelte-check` for `apps/web`
  2. `bun run lint`: `oxlint --deny-warnings`
  3. `bun run format:check`: `oxfmt --check`
  4. `bun run test`: `bun test`
  5. `bun run build`: web app build
- `bun run format`: write formatting with `oxfmt`
- `bun run --filter @livespec/web dev`: start the web app dev server
- `bun run test:journeys`: run the user journeys (e2e Army) and record missing cache entries (record locally with `bun run test:journeys --workers 1`: journeys share the dev fixture store); journeys start their own dev server on a free port, with the cache keyed by the pinned identity in `e2e/app.ts`, so parallel worktrees need no setup; export `E2E_MODEL_BASE_URL`, `E2E_MODEL_ID` and `E2E_MODEL_API_KEY` in the shell (no `.env`)
- `bun run test:journeys:replay`: replay the committed cache strictly (`CI=1`); needs no model
- `bun run test:smoke`: real-agent ACP smoke tests (`packages/session-pool/README.md`); set `SMOKE_<AGENT>_COMMAND` and `SMOKE_<AGENT>_MODEL` for `PI`, `PIG`, `OPENCODE` or `CLAUDE`, unset ones are skipped
- `bun run test:e2e`: Playwright technical checks. This and both `test:journeys*` scripts need `CHROME_HEADLESS_SHELL_PATH` pointing at the Chrome for Testing `chrome-headless-shell` 159.0.8154.59 binary (one browser for both runners); it serves on `127.0.0.1:4399`, and `LIVESPEC_E2E_PORT=<port>` runs it beside another worktree

## Layout

- `apps/web`: SvelteKit 3 web app (`@livespec/web`)
- `packages/*`: shared packages (`@livespec/<name>`), source in `src/`
- `tests/repo`: repository invariant tests (manifests, CI, license, conventions)
- `tests/journeys`: user journeys (`*.journey.ts`, e2e Army); `e2e/`: e2e Army support files
- `.e2e/cache/`: recorded journey cache, committed; the rest of `.e2e/` is ignored output
- `tests/e2e`: Playwright technical checks, not journeys
- `scripts/design`: design helper scripts, type-checked by their own tsconfig
- `scripts/lint`: oxlint JS plugin with `bun:test` rules oxlint lacks

## Adding a package

1. Copy `packages/sample` to `packages/<name>`.
2. Rename it to `@livespec/<name>` in `package.json`.
3. Run `bun install`.
4. Add dependencies with `bun add -E <pkg>` (exact versions).

## Conventions

- Bun only: use `bun`/`bunx`; no npm, pnpm or yarn; the only lockfile is `bun.lock`.
- English for code, docs, comments and commits.
- Follow the `coding-standards` skill; use `ddd-standards` for business logic and `svelte-coding-standards` for Svelte code.
- TDD: write the failing test first.
- Flaky tests: an issue names its class (time, readiness or shared resource) and the fix names the guard in `tests/repo/test-determinism.test.ts` that stops the class, or adds one; no retries or timeout raises as a fix.
- User journeys: a change with user-facing scenarios adds one journey per scenario and commits the recorded cache `.e2e/cache/` in the same PR. Title is `<Requirement> / <Scenario>`; actions go through `agent.act`, checks through `expect`; seed data only through `tests/journeys/support/seed.ts`. See the `e2e-army-testing` and `e2e-army-browser` skills.
- GET requests never have side effects; mutations go through SvelteKit `command`/`form` (POST).
- Pin exact versions; no ranges.
- Lint is strict for production code and relaxed for test code (the `testFiles` globs in `.oxlintrc.json`). In production code every suppression (`oxlint-disable*`, `eslint-disable*`, `@ts-expect-error`, `@ts-ignore`) needs an owner-approved entry in `lint/exceptions.json` (`file`, `rules`, the covered `code` line, `reason`, `approvedBy`); propose the fix first and ask before adding an entry. `bun run lint` also fails on stale entries.
- Use `#lib` imports instead of `$lib` in `apps/web`.
- License: PolyForm Strict 1.0.0 (`LICENSE.md`); every `package.json` uses `"license": "SEE LICENSE IN LICENSE.md"`.

## Telemetry smoke check (Rustrak)

Telemetry is off unless `LIVESPEC_TELEMETRY_DSN` is set. To check the whole path against the local Rustrak (`http://127.0.0.1:18080`, container `vr-rustrak`):

1. In Rustrak, create a project and copy its DSN. Never commit it.
2. Start the dev server (not the compiled binary; remote commands from it get 403, see #77): `LIVESPEC_DATA_DIR=<existing dir> LIVESPEC_TELEMETRY_DSN=<dsn> bun run --filter @livespec/web dev`.
3. Open the page so the browser SDK sends a pageload transaction, then call `raiseTestError` from the page (dev console: `await (await import('/src/routes/telemetry.remote.ts')).raiseTestError()`).
4. In Rustrak, expect: the error event, an `http.server` transaction, a browser pageload transaction sharing the error's trace id, and the `unexpected server error` log line (written by `raiseTestError`'s failure) with the same trace id.

The dev server needs an existing data dir (it does not create one). On Bun < 1.4.6 it logs `No diagnostics-channel injection detected`; harmless here, and traces still work.

The shared DSN reaches pi-acp once the session pool spawns it with `piAcpEnv(...)` and puts `propagator.inject()` into `session/prompt` `_meta`; until then pi-acp telemetry is verified by `cargo test -p pi-acp` (fake ingest).
