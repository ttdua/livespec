## 1. Config package and loader

Blocked by: none

- [x] 1.1 Scaffold `packages/config` from `packages/sample` as `@livespec/config` (exports `.` and `./testing`), add `valibot` and `@decimalturn/toml-patch` with `bun add -E`, depend on `@livespec/contracts` (workspace), run `bun install`
- [x] 1.2 Field table: every setting's file key, `AppConfig` key, env name, argv flag, Valibot schema, env/argv coercion and default (design D2), with tests for the rules in "Setting rules" and the names in "Setting names"
- [x] 1.3 `ConfigIssue`/`ConfigError` (exit code 2, one line per issue `<source>: <path> <reason>`) with tests
- [x] 1.4 Source readers: argv (`--port`, `--no-open`, unknown/malformed → source `argv`), env (`LIVESPEC_*`, empty = unset, boolean `true/false/1/0`) and TOML text (syntax error, non-table section, unknown keys ignored), each returning values or issues; move the existing `tests/web/daemon/args.test.ts` cases here
- [x] 1.5 Data dir resolution moved verbatim from `apps/web/src/lib/server/daemon/data-dir.ts` (`resolveDataDir`), with the existing `data-dir.test.ts` resolution cases moved to the package
- [x] 1.6 `loadAppConfig(input)`: resolve data dir, read `<dataDir>/config.toml` (missing = empty), merge argv > env > file > defaults, resolve relative `database_path`, platform browser default, collect all issues, deep-freeze; tests for every "AppConfig value", "Source precedence", "Setting names", "Setting rules" and "Validation names the source and field" scenario
- [x] 1.7 `readProcessInput()`, the only reader of `process.argv`/`process.env`, exported from the package
- [x] 1.8 `@livespec/config/testing`: `testAppConfig(overrides?)`

## 2. Config file store

Blocked by: 1

- [x] 2.1 Pure core `readConfigText(text)` and `patchConfigText(text, patch)` over toml-patch and the field table (set, `null` removes, validation, comments/unknown keys kept, malformed text refused) with tests
- [x] 2.2 `createConfigFileStore(path)` with `read()` (missing = empty) and atomic `write(patch)`: same-dir temp file opened `wx` mode `0600`, fsync, chmod `0600`, rename, temp removed on failure; an injectable fs seam for the mid-write failure test
- [x] 2.3 Tests for "Config file store" and "Atomic private config write" scenarios (mode `0600` on new and on existing `0644` file, failure before rename keeps old content and removes temp, invalid and malformed refused untouched, removed key falls back to default on next load)
- [x] 2.4 `createMemoryConfigFileStore(text?)` in `@livespec/config/testing` over the same pure core, with a test

## 3. Daemon reads AppConfig

Blocked by: 1

- [x] 3.1 `DaemonDeps`: replace `argv`, `env`, `platform`, `home` with `loadConfig: () => Promise<AppConfig>`; `ConfigError` → stderr + exit 2, other errors exit 1; use `config.dataDir`, `config.server.port`, `config.server.open`
- [x] 3.2 `openBrowser` takes the resolved command (`config.server.browser`) instead of `platform`/`env`; delete `apps/web/src/lib/server/daemon/args.ts` and `resolveDataDir` from `data-dir.ts` (keep `ensureDataDir`)
- [x] 3.3 Update `tests/web/daemon/{daemon,browser,data-dir}.test.ts` to the new deps with `testAppConfig`, keeping each existing scenario, and add the config-error exit 2 case
- [x] 3.4 `apps/web/src/main.ts` passes `loadConfig: () => loadAppConfig(readProcessInput())`; add `@livespec/config` to `apps/web/package.json`
- [x] 3.5 Executable tests in `tests/web/executable.test.ts`: "Port from config.toml", "Invalid config.toml stops start-up", "Port from the environment in use is fatal"; existing argument tests keep passing

## 4. Environment access invariant

Blocked by: 3

- [x] 4.1 `tests/repo/config-env.test.ts`: a `findEnvReads(files)` check over non-test sources of `apps/*/src` and `packages/*/src` for `process.env`, `Bun.env`, `process.argv`, `Bun.argv`, `import.meta.env` and `$env/` imports, exempting `packages/config/src` and `packages/adapter-bun`; one test on a synthetic violating file, one on the repository
- [x] 4.2 Run `bun run check` and fix any failure
