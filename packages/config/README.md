# @livespec/config

Typed, frozen `AppConfig` for livespec. Sources by precedence: argv, `LIVESPEC_*` environment, `<data dir>/config.toml`, defaults. Every invalid value is reported as `<source>: <path> <reason>` in one `ConfigError` (exit status 2).

- `loadAppConfig(readProcessInput())`: the only reader of process arguments and environment.
- `@livespec/config/testing`: `testAppConfig()` for tests, `createTestConfigSettings()` for the settings service.

## Settings view

`createConfigSettings({ input, store })` reads and writes the settings for the settings page. The argv and env layers are parsed once at creation (an invalid layer throws `ConfigError`); `config.toml` is read through `store` on every call, so the view shows what the next start resolves after a save.

- `readSettingsView()`: a `SettingsView` keyed by setting name. Each entry has `field`, `path` (`<section>.<key>`), `source` (`argv`, `env`, `file` or `default`) and `editable` (true for `file` and `default`). A plain entry has `value` (`null` when unset); a secret entry has only `set`, never a value.
- `writeSettings(patch)`: `Result<SettingsView, SettingsIssue[]>`. The patch holds typed values; `null` removes the setting from the file.

### Field names

| Path                           | Name               | Secret |
| ------------------------------ | ------------------ | ------ |
| `server.port`                  | `port`             | no     |
| `server.open`                  | `open`             | no     |
| `storage.database_path`        | `databasePath`     | no     |
| `storage.busy_timeout_ms`      | `busyTimeoutMs`    | no     |
| `telemetry.dsn`                | `_dsn`             | yes    |
| `telemetry.environment`        | `environment`      | no     |
| `telemetry.release`            | `release`          | no     |
| `telemetry.traces_sample_rate` | `tracesSampleRate` | no     |
| `telemetry.logs`               | `logs`             | no     |
| `log.level`                    | `level`            | no     |
| `forge.tea_config`             | `teaConfig`        | no     |
| `notifications.desktop`        | `desktop`          | no     |

`SETTING_FIELDS` lists these names in table order.

### Sources and editability

Precedence is argv > env > `config.toml` > default. Only `file` and `default` values are editable. A write to an `argv` or `env` value is refused with `is set by <source> and cannot be changed here`.

### Write rules

- An omitted field is not written.
- A non-secret value equal to the current view value is not written, so resubmitting a read-only field is accepted.
- A secret `""` keeps the stored value, whatever its source.
- A secret `null` clears the file value; it is refused when the source is `env` or `argv`.
- A new secret is stored but not returned in the view.
- Every refusal in one patch is reported; a refused write changes nothing.

### Issues

`SettingsIssue` is `{ field?, message }`. A field issue names the setting and carries its rule text. A form-level issue (no `field`) covers an unknown setting name, a malformed `config.toml` or a section that is not a table. Messages never contain a submitted, stored, env or argv value.

### Invalid `config.toml`

If `config.toml` is invalid when the page reads it, `readSettingsView()` throws `ConfigError`. A write cannot repair it: `writeSettings` returns the file's issues and leaves the file untouched. Fix the file itself (line and column are in the message), then retry.
