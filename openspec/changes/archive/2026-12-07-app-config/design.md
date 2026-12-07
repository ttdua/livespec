## Context

`app-daemon` (merged) gets raw process inputs from `apps/web/src/main.ts`, which passes `process.argv`, `process.env`, `process.platform` and `homedir()` to `runDaemon`. Inside the daemon, `args.ts` parses `--port`/`--no-open` with `node:util` `parseArgs` (`UsageError`, exit 2), `data-dir.ts` resolves `LIVESPEC_DATA_DIR`/`XDG_DATA_HOME`/the OS default, and `browser.ts` reads `LIVESPEC_BROWSER`. The SvelteKit server is built by the vendored adapter-bun with `envPrefix: "LIVESPEC_"` and an `entry`. In that mode the adapter only reads its own request-handling variables (`LIVESPEC_XFF_DEPTH`, `LIVESPEC_ORIGIN`, …), so the names this change adds do not collide with it. `@livespec/store` currently hard-codes `busy_timeout = 5000`, and the sqlite-store spec requires at least 5000 ms. Nothing consumes telemetry or log settings yet; `composition-root` (#72) will.

## Goals / Non-Goals

**Goals:**
- One package, `@livespec/config`, that owns every read of process arguments and environment, and returns a deep-frozen `AppConfig`.
- Per-source validation, so an error names the exact source and key.
- A config file store whose write is validated, atomic, `0600`, and keeps comments and unknown keys.
- A daemon that depends only on `AppConfig`.

**Non-Goals:**
- Wiring `storage`, `telemetry` or `log` into adapters (`composition-root` #72); the store keeps its own busy timeout until then.
- The settings page (#64), domain settings in SQLite, hot reload, and warnings about the mode of an existing `config.toml`.

## Decisions

### D1. Package `@livespec/config` at `packages/config`
It is a plain workspace package created from `packages/sample` (`exports`: `.` and `./testing`), with runtime dependencies `valibot` and `@decimalturn/toml-patch` pinned exactly, and `@livespec/contracts` (workspace) for `Result`/`ok`/`err`. A package rather than `apps/web/src/lib/server/config` because the invariant test needs one clear exempt boundary and the settings page and composition root import it from the app. Nothing in it is SvelteKit-specific.

### D2. One declarative field table drives every source
Each setting is one entry: config path (`telemetry.traces_sample_rate`), `AppConfig` key (`telemetry.tracesSampleRate`), env name (or none), argv flag (or none), a Valibot schema for typed values (file), a string coercion (env/argv) and a default. The table is used by the argv parser, the env reader, the file reader, the merge and the file store's validation, so a new key is one line in one place. The alternative, a single schema for the merged object, cannot say which source supplied a bad value, so the issue's error format would be lost.

The key table is normative in `specs/app-config/spec.md` ("Setting names", "Setting rules", "AppConfig value" defaults); this copy adds the reasons. Keys (file key → env → argv → default):

| Path | Env | Argv | Type / rule | Default |
|---|---|---|---|---|
| `server.port` | `LIVESPEC_PORT` | `--port` | integer 1..65535 | unset (preferred-port scan) |
| `server.open` | `LIVESPEC_OPEN` | `--no-open` (sets false) | boolean | `true` |
| `server.browser` | `LIVESPEC_BROWSER` | — (env only) | non-empty string | `open` on macOS, `xdg-open` otherwise |
| `storage.database_path` | `LIVESPEC_STORAGE_DATABASE_PATH` | — | non-empty string; relative → resolved against the data dir | `<data dir>/livespec.db` |
| `storage.busy_timeout_ms` | `LIVESPEC_STORAGE_BUSY_TIMEOUT_MS` | — | integer ≥ 5000 | `5000` |
| `telemetry.dsn` | `LIVESPEC_TELEMETRY_DSN` | — | `http(s)` URL | unset (telemetry off) |
| `telemetry.environment` | `LIVESPEC_TELEMETRY_ENVIRONMENT` | — | non-empty string | `production` |
| `telemetry.release` | `LIVESPEC_TELEMETRY_RELEASE` | — | non-empty string | unset (the composition root supplies the build version) |
| `telemetry.traces_sample_rate` | `LIVESPEC_TELEMETRY_TRACES_SAMPLE_RATE` | — | number 0..1 | `1` |
| `telemetry.logs` | `LIVESPEC_TELEMETRY_LOGS` | — | boolean | `true` |
| `log.level` | `LIVESPEC_LOG_LEVEL` | — | `debug` \| `info` \| `warn` \| `error` | `info` |

Assumptions recorded as my calls: `traces_sample_rate` defaults to `1`, because there is a single local user, the volume is tiny and nothing is sent without a DSN. Env booleans accept `true`/`false`/`1`/`0`. An empty env value counts as unset, as `LIVESPEC_DATA_DIR` already behaves. `server.browser` is env only because it exists for tests and power users, not for the settings page. A file key `server.browser` is therefore an unknown key: preserved and ignored.

### D3. Data dir first, then the file
`dataDir` is resolved with the existing `app-daemon` rule, moved verbatim into the config package, before `<dataDir>/config.toml` is read. It is not a file key. A missing file means no file values. The loader does not create the data dir; the daemon still calls `ensureDataDir(config.dataDir)`.

### D4. Errors: `ConfigError` with all issues, exit status 2
Each source is validated on its own and every issue is collected. `ConfigError` (`exitCode = 2`) carries `issues: { source, path, message }[]` and prints one line per issue as `<source>: <path> <message>`, for example `config.toml: telemetry.traces_sample_rate must be between 0 and 1`, `LIVESPEC_LOG_LEVEL: log.level must be one of debug, info, warn, error`, or `--port: server.port must be an integer from 1 to 65535`. A TOML syntax error, or a section that is not a table, is one issue with source `config.toml`; the store's `read`/`write` report it the same way and a write never replaces a malformed file. An unknown or malformed argv option (`--bogus`, a missing value) has source `argv`. Unknown file keys and sections are ignored (and preserved by the store) for forward compatibility. Reporting all issues at once saves round trips for the user.

### D5. Process inputs are read in exactly one function
`readProcessInput()` in the config package returns `{ argv: process.argv.slice(2), env: process.env, platform: process.platform, home: homedir() }`. `loadAppConfig(input)` is otherwise pure except for reading the file, which keeps it testable with literal inputs and temp dirs. `main.ts` passes `loadConfig: () => loadAppConfig(readProcessInput())` to `runDaemon`. The invariant test (`tests/repo/config-env.test.ts`) scans the non-test sources of `apps/*/src` and `packages/*/src` for `process.env`, `Bun.env`, `process.argv`, `Bun.argv`, `import.meta.env` and `$env/` imports, and exempts `packages/config/src` and `packages/adapter-bun` (its `envPrefix` guard). `scripts/design` (dev tooling, not shipped) and test files are outside the scan.

### D6. Daemon takes `loadConfig`
`DaemonDeps` drops `argv`, `env`, `platform` and `home` and gains `loadConfig: () => Promise<AppConfig>`. `runDaemon` calls it first: a `ConfigError` is printed to stderr and exits 2, any other error exits 1 (as today). `args.ts` and `resolveDataDir` are removed from the daemon. `openBrowser` takes the resolved command (`config.server.browser`) instead of `platform`/`env`. A port from env or file behaves like `--port` (fatal when busy, ignored on a second launch).

### D7. Config file store = pure text core + atomic I/O shell
- Pure core: `readConfigText(text)` → `Result<ConfigFileValues, ConfigIssue[]>`, and `patchConfigText(text, patch)` → `Result<string, ConfigIssue[]>`. A patch is `{ [section]?: { [key]?: value | null } }`, where `null` removes the key. The core parses `text` with toml-patch, applies the patch to the parsed document, validates every known key of the result with the field table, and renders it with `patch(text, next)`, which keeps comments, layout and unknown keys.
- I/O shell: `createConfigFileStore(path)` provides `read()`, which returns empty values when the file is missing, and `write(patch)`. `write` validates first, so a rejected write touches nothing. It then writes `<path>.<random>.tmp` in the same directory, opened with `wx` and mode `0o600`, runs `fsync`, `chmod 0o600` (against umask) and `rename` over `path`, and removes the temp file on any failure. Same-directory rename is atomic on POSIX, so a crash leaves either the old file or the new one, plus at most a stray temp file that is never read.
- `@livespec/config/testing` exports `testAppConfig(overrides?)` (a frozen config with defaults and a temp-free `dataDir`) and `createMemoryConfigFileStore(text?)`, an in-memory fake over the same pure core, for the composition root and settings page tests.

### D8. Freezing
`loadAppConfig` builds a plain object from the merged values and deep-freezes it (`Object.freeze` on every section). The type is `Readonly` all the way down, so a mutation fails to compile and throws at runtime (ES modules are strict).

## Risks / Trade-offs

- [toml-patch formatting quirks, e.g. where a new section is appended] → tests pin the behaviour that matters (values updated, comments and unknown keys kept, new keys added). Exact whitespace is not a contract.
- [A typo in a file key is silently ignored] → accepted for forward compatibility and preservation. The settings page writes known keys only.
- [Stray `*.tmp` files after a crash] → harmless and never read. Cleanup is deferred until it is seen in practice.
- [Moving argument and data dir tests from `tests/web/daemon/` into `packages/config`] → the existing scenarios are kept one for one (`--port=<n>`, invalid ports, `--bogus`, the per-OS data dir cases), so coverage does not drop.
- [`busy_timeout_ms` is not yet applied to the store] → documented in the non-goals; `composition-root` wires it.

## Migration Plan

There is no persisted data to migrate. Existing launches (`--port`, `--no-open`, `LIVESPEC_DATA_DIR`, `LIVESPEC_BROWSER`) behave as before. Rollback is a revert of the change.

## Open Questions

None.
