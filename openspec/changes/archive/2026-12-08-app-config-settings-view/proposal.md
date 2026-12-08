## Why

The app settings page (`ui-settings-library`, #64) must read and write `config.toml` through remote functions, and reads for the browser must never contain secrets (`30-platform.md` §1b). Today `@livespec/config` only reads `config.toml` with `telemetry.dsn` in clear, does not say where a value comes from, and reports write issues by dotted file path (`path: ""` for a TOML syntax error), which a form cannot map to its fields. This change closes those gaps before the page is built.

## What Changes

**Settings view (new)**
- `readSettingsView()` lists every setting that has a `config.toml` key with its field name, its value as the next start will resolve it, its source (`argv`, `env`, `file`, `default`) and whether the UI may change it (read-only when set by `argv` or `env`).
- Secrets (the telemetry DSN) are reported only as set or not set, never with their value.

**Settings write (new)**
- A write takes values keyed by field name (`null` clears a setting), refuses read-only settings, keeps a stored secret when given an empty value, validates through the existing field rules and returns the new view.
- Every write issue carries a field name from a documented mapping (`telemetry.dsn` → `_dsn`, `log.level` → `level`, …) or is a form-level issue (TOML syntax error, a section that is not a table, an unknown field). Issue messages never contain values.

**Unchanged**
- `loadAppConfig`, the frozen `AppConfig`, startup `ConfigError` text, and the `ConfigFileStore` read and write contract.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `app-config`: adds the requirements "Settings field names", "Settings view", "Secrets in the settings view", "Settings write", "Secret write" and "Settings write issues"; existing requirements are unchanged.

## Impact

- `packages/config/src`: `fields.ts` (field name and secret flag), `merge.ts` (precedence that also reports the source), `load.ts` (shared process layers), new `settings/` module, `index.ts`, `testing.ts`, `README.md`.
- New public exports of `@livespec/config`: `createConfigSettings`, `ConfigSettings`, `SettingsView`, `SettingView`, `SettingsPatch`, `SettingsIssue`, `SettingField`, `SettingSource`; `@livespec/config/testing` gains `createTestConfigSettings`.
- Consumers: `ui-settings-library` (#64) registers the service in the composition root and builds the page on it. No dependency, schema or migration change.
