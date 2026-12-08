## Design Summary

Intent: the app settings page (`ui-settings-library`, #64) must read and write `config.toml` through remote functions without ever sending the telemetry DSN to the browser (`30-platform.md` §1b: "Reads for the browser never contain secrets", secret inputs named `_…`, validation failures carry issues that map to `invalid(issue.<field>(...))`). Today `@livespec/config` offers only `ConfigFileStore.read()`, which returns `ConfigFileValues` with `telemetry.dsn` in clear, issues keyed by a dotted file path with `path: ""` for a TOML syntax error, and no record of which source set a value.

Scope (settled in issue #104): a settings view `readSettingsView()` listing every editable setting with its value, its source (`file`, `env`, `argv`, `default`) and whether the UI may change it (env or argv makes it read-only); secrets reported as `{ set: boolean }`; write issues that carry a field name from a documented mapping (`telemetry.dsn` → `_dsn`, …) or are form-level; secret writes where an empty value keeps the stored secret and an explicit clear removes it.

Out of scope: the settings page itself (`ui-settings-library`), remote functions, app events, hot reload.

Living spec touched: `app-config`. Existing requirements involved:
- *Config file store* (read returns the file's settings; write applies a patch, `null` removes a key): unchanged; the settings service is built on top of it.
- *Source precedence* (argv > env > file > default, empty env var counts as unset): reused as-is to compute each setting's source.
- *Setting names* (`server.browser` has no file key): defines which settings are editable.
- *Validation names the source and field* (startup message `<source>: <field path> <reason>`): unchanged; start-up errors keep their current text. The change adds a new requirement for settings-write issues rather than altering this one.

Goals: a browser-safe read; a write whose every issue maps to a form field or to the form; secret semantics a password-style field can use. Anti-goals: any value or issue message that contains the DSN; a second copy of the precedence rules outside `@livespec/config`; a read that reports the running (frozen) config after a save, since saves apply only after restart.

## Alternatives Considered

### Alternative A: Settings service in `@livespec/config` that recomputes from the process input and the current file
- **Approach**: a service built from the process input (argv, env) and the `ConfigFileStore`; each read parses the current `config.toml` and applies the existing precedence per field to report value and source; writes go through the store and return the new view.
- **Pros**: one owner of precedence and field rules; reflects the file after a save (what the next start will use); no change to `loadAppConfig` or the frozen `AppConfig`; testable with the in-memory store.
- **Cons**: env and argv are re-parsed per read (cheap, a dozen fields).
- **Why chosen**: see Agreed Approach.

### Alternative B: Record provenance in the loader at start
- **Approach**: `loadAppConfig` also returns a frozen per-field source map captured at start.
- **Pros**: no extra parsing; one load.
- **Cons**: stale after the first save, the page would show the running values instead of the saved ones; the loader's return shape changes for every caller.
- **Why not chosen**: contradicts "restart to apply"; the page must show what was saved.

### Alternative C: Build the view in the web app (feature `server/` service)
- **Approach**: the UI change reads env/argv layers and the file store and redacts there.
- **Pros**: no package change now.
- **Cons**: duplicates precedence and field tables outside `@livespec/config`; env reading outside the config package breaks the *Only the config package reads the process environment* invariant; the issue assigns this API to this change.
- **Why not chosen**: violates an existing requirement and the issue's scope.

## Agreed Approach

Alternative A. `@livespec/config` gains a settings service (read the view, write a settings patch) over the existing `ConfigFileStore` and field table, plus a testing helper that builds it from an in-memory store and a fake process input, so `ui-settings-library` can test without files or a real environment.

## Key Decisions

- Editable settings are the fields that have a `config.toml` key (every field except `server.browser`); the UI chooses which of them it shows.
- Each setting has one field name, unique across sections, from a documented table: the `AppConfig` prop name, prefixed `_` for secrets (`telemetry.dsn` → `_dsn`, `telemetry.traces_sample_rate` → `tracesSampleRate`, …). The table is part of the spec.
- Value and source describe what the next start will use: argv, then env, then the current file, then the default. A setting whose source is `env` or `argv` is read-only.
- Secrets (the DSN today) appear only as `{ set: boolean }`, never as a value, in the view and in issue messages.
- Writing: an omitted field is untouched; `null` clears it (removes the key, the default applies); for a secret, an empty string keeps the stored value and `null` clears it.
- A write to a read-only setting is refused with an issue on that field, so the rule holds even if the browser sends it.
- Write issues are `{ field, message }` with `field` a field name, or form-level (no field) for a TOML syntax error or anything not tied to one setting. Messages never contain values. Startup `ConfigError` text stays unchanged.
- A successful write returns the new view, so the remote function can `.set()` the page query (§1b "every mutation returns the new state").

## Open Questions

None. Issue #104 lists none; the decisions above are calls made within its settled scope.
