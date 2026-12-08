## ADDED Requirements

### Requirement: Settings field names
Every setting that has a `config.toml` key SHALL have one settings field name, unique across sections, used by the settings view and the settings write. The field name MUST be the `AppConfig` property name, prefixed with `_` for a secret setting. `telemetry.dsn` MUST be the only secret setting, and `server.browser`, which has no file key, MUST have no field name.

#### Scenario: The mapping is complete and unique
- **WHEN** the settings view is read with nothing configured
- **THEN** its fields and paths are exactly `port` (`server.port`), `open` (`server.open`), `databasePath` (`storage.database_path`), `busyTimeoutMs` (`storage.busy_timeout_ms`), `_dsn` (`telemetry.dsn`), `environment` (`telemetry.environment`), `release` (`telemetry.release`), `tracesSampleRate` (`telemetry.traces_sample_rate`), `logs` (`telemetry.logs`), `level` (`log.level`) and `teaConfig` (`forge.tea_config`), and only `_dsn` is marked secret

### Requirement: Settings view
`readSettingsView()` SHALL return, per settings field, its path, value, source (`argv`, `env`, `file` or `default`) and whether it is editable. The source MUST be the one the next start would use, with arguments and environment as read at service creation and `config.toml` re-read on every call. The value MUST be that source's raw value (paths unresolved), `null` when unset with no default; a secret has no value. A setting MUST be editable exactly when its source is `file` or `default`.

#### Scenario: Defaults are editable
- **WHEN** the view is read with no arguments, no `LIVESPEC_*` settings and no `config.toml`
- **THEN** `level` has value `info`, source `default` and is editable, and `release` has value `null`, source `default` and is editable

#### Scenario: A value set through env is read-only
- **WHEN** `config.toml` sets `[log] level = "warn"` and `LIVESPEC_LOG_LEVEL=debug` is set
- **THEN** `level` has value `debug`, source `env` and is not editable

#### Scenario: A value set through argv is read-only
- **WHEN** the arguments are `--port 5003` and `config.toml` sets `[server] port = 5001`
- **THEN** `port` has value 5003, source `argv` and is not editable

#### Scenario: --no-open is read-only
- **WHEN** the arguments are `--no-open`
- **THEN** `open` has value false, source `argv` and is not editable

#### Scenario: A file value is editable
- **WHEN** `config.toml` sets `[telemetry] traces_sample_rate = 0.5` and nothing else sets it
- **THEN** `tracesSampleRate` has value 0.5, source `file` and is editable

#### Scenario: Relative path is reported as written
- **WHEN** `config.toml` sets `[storage] database_path = "db/main.db"`
- **THEN** `databasePath` has value `db/main.db` and source `file`

#### Scenario: The view follows a save
- **WHEN** the view is read, then a write sets `level` to `error`, then the view is read again
- **THEN** the second view has `level` with value `error` and source `file`, although the running `AppConfig` is unchanged

#### Scenario: Arguments and environment are fixed at creation
- **WHEN** the service is created with `LIVESPEC_LOG_LEVEL=debug` and the environment object is changed to `LIVESPEC_LOG_LEVEL=warn` afterwards
- **THEN** the view still reports `level` as `debug` from `env`

#### Scenario: A malformed file fails the read
- **WHEN** `config.toml` is not valid TOML, and in a second case is valid TOML that sets `[log] level = "verbose"`, and the view is read
- **THEN** each read fails with a message starting with `config.toml:`

### Requirement: Secrets in the settings view
The settings view SHALL report a secret setting only as set or not set, with its source and editability, and no part of the view MUST contain a secret's value.

#### Scenario: The DSN never appears in the view
- **WHEN** `config.toml` sets `[telemetry] dsn = "https://key@errors.example/1"`, and in a second case `LIVESPEC_TELEMETRY_DSN=https://key@errors.example/2` is set instead
- **THEN** `_dsn` is set, with source `file` and then `env`, and the JSON serialisation of the whole view contains neither the DSN nor `key@errors.example`

#### Scenario: An unset DSN
- **WHEN** nothing sets the DSN
- **THEN** `_dsn` is not set, with source `default`, and is editable

### Requirement: Settings write
The settings write SHALL apply typed values keyed by field name to `config.toml` through the config file store: an omitted field, or a non-secret value equal to the field's current value, is untouched; `null` removes the setting from the file; any other value sets it. A write that would change a field that is not editable, or names an unknown field, MUST be refused before the file is touched. A write MUST return either the new settings view or its issues.

#### Scenario: A valid write returns the new view
- **WHEN** a write sets `tracesSampleRate` to 0.25 and `level` to `null` on a file that sets `[log] level = "warn"`
- **THEN** the write succeeds, the file sets `traces_sample_rate = 0.25` and no longer sets `log.level`, and the returned view has `tracesSampleRate` 0.25 from `file` and `level` `info` from `default`

#### Scenario: A read-only setting is refused
- **WHEN** `LIVESPEC_LOG_LEVEL=debug` is set and a write sets `level` to `warn`, and in a second case to `null`
- **THEN** each write fails with an issue whose field is `level`, and the file is unchanged

#### Scenario: An unchanged read-only setting is accepted
- **WHEN** `LIVESPEC_LOG_LEVEL=debug` is set and a write sets `level` to `debug` and `tracesSampleRate` to 0.5
- **THEN** the write succeeds, the file sets `traces_sample_rate = 0.5` and does not set `log.level`

#### Scenario: An unchanged default is not written
- **WHEN** nothing is configured and a write sets `level` to `info`
- **THEN** the write succeeds, the file does not set `log.level`, and `level` keeps source `default`

### Requirement: Secret write
For a secret field, the settings write SHALL treat an empty string as untouched, whatever the source, and MUST remove the stored value when given `null` if the field is editable. A new secret value MUST be stored and MUST NOT appear in the returned view.

#### Scenario: An empty secret keeps the stored one
- **WHEN** `config.toml` sets `[telemetry] dsn = "https://a@e.example/1"` and a write sets `_dsn` to `""` and `level` to `warn`
- **THEN** the file still holds `https://a@e.example/1` and sets `level = "warn"`

#### Scenario: An empty secret is untouched in every state
- **WHEN** a write sets `_dsn` to `""` with nothing configured, and in a second case with `LIVESPEC_TELEMETRY_DSN=https://a@e.example/1` set
- **THEN** each write succeeds and the file does not set `telemetry.dsn`

#### Scenario: A secret from env cannot be probed
- **WHEN** `LIVESPEC_TELEMETRY_DSN=https://a@e.example/1` is set and a write sets `_dsn` to `https://a@e.example/1`
- **THEN** the write fails with an issue whose field is `_dsn`, as it would for any other non-empty value

#### Scenario: A null secret from env is refused
- **WHEN** `LIVESPEC_TELEMETRY_DSN=https://a@e.example/1` is set and a write sets `_dsn` to `null`
- **THEN** the write fails with an issue whose field is `_dsn`

#### Scenario: A null secret clears it
- **WHEN** `config.toml` sets `[telemetry] dsn = "https://a@e.example/1"` and a write sets `_dsn` to `null`
- **THEN** the file no longer sets `telemetry.dsn` and the returned view reports `_dsn` as not set

#### Scenario: A new secret is stored but not returned
- **WHEN** a write sets `_dsn` to `https://b@e.example/2`
- **THEN** the file holds that DSN, and the returned view reports `_dsn` as set and does not contain `b@e.example`

### Requirement: Settings write issues
A refused settings write SHALL return issues, each with a settings field name or no field (form-level). A validation failure or refusal of one setting MUST carry its field name, even for an invalid stored value the write did not submit; a TOML syntax error, a section that is not a table, or an unknown field MUST be form-level. A form-level issue from the file MUST have a message starting with `config.toml:`. No issue message MUST contain a submitted or stored value.

#### Scenario: An invalid value maps to its field
- **WHEN** a write sets `tracesSampleRate` to 2
- **THEN** the write fails with one issue whose field is `tracesSampleRate`, and the file is unchanged

#### Scenario: An empty non-secret value maps to its field
- **WHEN** a write sets `environment` to `""`
- **THEN** the write fails with an issue whose field is `environment`, and the file is unchanged

#### Scenario: An invalid stored value maps to its field
- **WHEN** `config.toml` sets `[log] level = "verbose"` and a write sets `tracesSampleRate` to 0.5, and in a second case sets `level` to `warn`
- **THEN** each write fails with only the issue whose field is `level`, and the file is unchanged

#### Scenario: A wrongly typed value maps to its field
- **WHEN** a write sets `port` to the string `"80"`
- **THEN** the write fails with an issue whose field is `port`, and the file is unchanged

#### Scenario: A section that is not a table is a form-level issue
- **WHEN** `config.toml` holds `log = 3` and a write sets `tracesSampleRate` to 0.5
- **THEN** the write fails with an issue that has no field and a message starting with `config.toml:`

#### Scenario: A malformed file is a form-level issue
- **WHEN** `config.toml` is not valid TOML and a write sets `level` to `warn`
- **THEN** the write fails with an issue that has no field and a message starting with `config.toml:`, and the file is unchanged

#### Scenario: An unknown field is a form-level issue
- **WHEN** a write names the field `browser`
- **THEN** the write fails with an issue that has no field, and the file is unchanged

#### Scenario: Issue messages carry no values
- **WHEN** a write sets `_dsn` to `ftp://secret@e.example/1`
- **THEN** the write fails with an issue whose field is `_dsn`, and no issue message contains `ftp://secret@e.example/1` or `secret@e.example`
