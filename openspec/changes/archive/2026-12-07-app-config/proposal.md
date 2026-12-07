## Why

The daemon reads `process.argv` and `process.env` directly (`main.ts`, `data-dir.ts`, `browser.ts`), and the coming telemetry, logging and storage settings have no home. D29 calls for one typed bootstrap config read once at start, before the database opens, so that the composition root (#72) and the settings page (#64) build on a single validated value. Without it, configuration ends up scattered across modules.

## What Changes

- New workspace package `@livespec/config`:
  - a frozen `AppConfig` with sections `server`, `storage`, `telemetry` and `log`, plus the resolved `dataDir`;
  - a loader that resolves argv > env (`LIVESPEC_*`) > `<data dir>/config.toml` > defaults, and validates each source with Valibot;
  - a config file store that reads and writes `config.toml` atomically with mode `0600`, keeping unknown keys and comments.
- New runtime dependencies, pinned exactly: `valibot` and `@decimalturn/toml-patch`.
- `app-daemon` takes an `AppConfig` instead of `argv`/`env`. Argument parsing, data dir resolution and the `LIVESPEC_BROWSER` lookup move into the config package.
- New repo invariant test: no module outside the config package reads `process.env`, `Bun.env` or `process.argv`. adapter-bun is excepted because of its `envPrefix` guard.

**Invalid configuration exit status**
- From: only invalid command-line arguments exit with status 2.
- To: an invalid value from any source (argv, env or `config.toml`) exits with status 2 and names the source and the field path. A port or the open flag set in env or the file has the same effect as `--port` / `--no-open`.
- Reason: there is one configuration surface with one failure rule.
- Impact: non-breaking for existing flags. New env and file settings become valid inputs.

## Capabilities

### New Capabilities
- `app-config`: bootstrap configuration with source precedence, validation with source and field path, a frozen `AppConfig`, the config file store (validated, atomic, `0600`, preserving unknown keys and comments), and the invariant that only the config package reads the process environment and arguments.

### Modified Capabilities
- `app-daemon`: requirement "Command-line arguments". Flags become one source of `AppConfig`, env and file values for the same settings behave like the flags, and any invalid configuration exits with status 2.

## Impact

- Code: new `packages/config/`. Changed: `apps/web/src/main.ts`, `apps/web/src/lib/server/daemon/{daemon,args,data-dir,browser}.ts` and their tests under `tests/web/daemon/`. New test `tests/repo/config-env.test.ts`.
- Dependencies: `valibot`, `@decimalturn/toml-patch` (both zero-dependency, MIT).
- Out of scope: the settings page UI, domain settings in SQLite, hot reload.
