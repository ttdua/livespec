# app-config Specification

## Purpose

Defines `@livespec/config`, the bootstrap configuration of the livespec workbench: one typed, frozen `AppConfig` resolved once at start from command-line arguments, `LIVESPEC_*` environment variables, `<data dir>/config.toml` and defaults, in that order; per-setting names and validation rules with errors that name the source and field; a config file store that writes `config.toml` atomically with mode `0600` while keeping comments and unknown keys; and the rule that only this package reads the process environment and arguments.

## Requirements

### Requirement: AppConfig value
The `@livespec/config` package SHALL provide one typed `AppConfig` value. It holds the resolved data directory and the sections `server` (port, open, browser command), `storage` (database path, busy timeout), `telemetry` (DSN, environment, release, traces sample rate, logs on/off), `log` (level), `forge` (tea config path, tea config lookup paths) and `notifications` (desktop notifications on/off). `forge.teaConfigPaths` MUST be `[forge.teaConfig]` when the tea config path is set, and otherwise tea's own lookup order: `<XDG config home>/tea/config.yml`, then `<home>/.tea/tea.yml`, where the XDG config home is `XDG_CONFIG_HOME` when set and non-empty, else `<home>/Library/Application Support` on macOS and `<home>/.config` elsewhere; `<home>` is the home directory of the process input. A relative `forge.tea_config` MUST resolve against the data directory. The loader MUST build it once per start and return it deeply frozen, so that assigning to any of its properties fails.

#### Scenario: Defaults when nothing is configured
- **WHEN** the configuration is loaded on Linux with no arguments, no `LIVESPEC_*` variables other than `LIVESPEC_DATA_DIR=<d>`, and no `<d>/config.toml`
- **THEN** `server.port` is unset, `server.open` is true, `server.browser` is `xdg-open`, `storage.databasePath` is `<d>/livespec.db`, `storage.busyTimeoutMs` is 5000, `telemetry.dsn` is unset, `telemetry.environment` is `production`, `telemetry.tracesSampleRate` is 1, `telemetry.logs` is true, `log.level` is `info`, `forge.teaConfig` is unset and `notifications.desktop` is true

#### Scenario: The value is frozen
- **WHEN** code assigns to `config.log.level` or `config.server` of a loaded `AppConfig`
- **THEN** the assignment throws and the value is unchanged

#### Scenario: macOS browser default
- **WHEN** the configuration is loaded on macOS with nothing configured
- **THEN** `server.browser` is `open` and `telemetry.release` is unset

#### Scenario: Default tea lookup paths
- **WHEN** the configuration is loaded with home `/h` and nothing configured, once on Linux without `XDG_CONFIG_HOME`, once on Linux with `XDG_CONFIG_HOME=/x`, and once on macOS without `XDG_CONFIG_HOME`
- **THEN** `forge.teaConfigPaths` is `/h/.config/tea/config.yml, /h/.tea/tea.yml`, then `/x/tea/config.yml, /h/.tea/tea.yml`, then `/h/Library/Application Support/tea/config.yml, /h/.tea/tea.yml`

#### Scenario: Configured tea config path
- **WHEN** `LIVESPEC_FORGE_TEA_CONFIG=/etc/tea.yml` is set, or `config.toml` sets `[forge] tea_config = "/etc/tea.yml"`
- **THEN** `forge.teaConfig` is `/etc/tea.yml` and `forge.teaConfigPaths` is `/etc/tea.yml` alone

#### Scenario: Relative tea config path
- **WHEN** `LIVESPEC_DATA_DIR=<d>` is set and `config.toml` sets `[forge] tea_config = "tea.yml"`
- **THEN** `forge.teaConfigPaths` is `<d>/tea.yml` alone

### Requirement: Setting names
Each setting SHALL be named by its `config.toml` key `<section>.<key>` and read from the variable `LIVESPEC_<SECTION>_<KEY>` in upper case, except `server.port`, `server.open` and `server.browser`, which use `LIVESPEC_PORT`, `LIVESPEC_OPEN` and `LIVESPEC_BROWSER`. Only `--port <n>` and `--no-open` MUST be accepted as arguments, and `server.browser` MUST have no file key.

#### Scenario: Section variable name
- **WHEN** `LIVESPEC_TELEMETRY_TRACES_SAMPLE_RATE=0.25` is set
- **THEN** `telemetry.tracesSampleRate` is 0.25

### Requirement: Setting rules
Values SHALL satisfy these rules: `server.port` an integer 1..65535; `server.open`, `telemetry.logs` and `notifications.desktop` booleans (TOML booleans in the file; `true`, `false`, `1`, `0` in variables); `storage.busy_timeout_ms` an integer of at least 5000; `telemetry.dsn` an http(s) URL; `telemetry.traces_sample_rate` a number 0..1; `log.level` one of debug, info, warn, error; other settings non-empty strings. A relative `storage.database_path` MUST resolve against the data directory.

#### Scenario: Boolean forms
- **WHEN** `LIVESPEC_TELEMETRY_LOGS=1` is set, or `config.toml` sets `[telemetry] logs = "yes"`
- **THEN** the first gives `telemetry.logs` true and the second fails naming `config.toml: telemetry.logs`

#### Scenario: Busy timeout below the minimum
- **WHEN** `config.toml` sets `[storage] busy_timeout_ms = 4999`
- **THEN** loading fails with a message containing `config.toml: storage.busy_timeout_ms`

#### Scenario: DSN that is not an http URL
- **WHEN** `LIVESPEC_TELEMETRY_DSN=ftp://errors.example/1` is set
- **THEN** loading fails with a message containing `LIVESPEC_TELEMETRY_DSN: telemetry.dsn`

#### Scenario: Relative database path
- **WHEN** `LIVESPEC_DATA_DIR=<d>` is set and `config.toml` sets `[storage] database_path = "db/main.db"`
- **THEN** `storage.databasePath` is `<d>/db/main.db`

#### Scenario: Open flag and browser from the environment
- **WHEN** `LIVESPEC_OPEN=0` and `LIVESPEC_BROWSER=/usr/bin/firefox` are set
- **THEN** `server.open` is false and `server.browser` is `/usr/bin/firefox`

#### Scenario: --no-open
- **WHEN** the arguments are `--no-open` and `config.toml` sets `[server] open = true`
- **THEN** `server.open` is false

#### Scenario: Desktop notifications from each source
- **WHEN** `LIVESPEC_NOTIFICATIONS_DESKTOP=0` is set, and in a second case `config.toml` sets `[notifications] desktop = false`, and in a third case `config.toml` sets `[notifications] desktop = "off"`
- **THEN** the first two give `notifications.desktop` false and the third fails naming `config.toml: notifications.desktop`

### Requirement: Source precedence
Each setting SHALL be taken from the highest-priority source that sets it: command-line arguments, then `LIVESPEC_*` environment variables, then `<data dir>/config.toml`, then the default. The data directory MUST be resolved as the `app-daemon` capability specifies before `config.toml` is read. An empty environment variable MUST count as unset, and a missing `config.toml` as a file that sets nothing.

#### Scenario: Empty variable and missing file
- **WHEN** `LIVESPEC_LOG_LEVEL` is set to the empty string and `<data dir>/config.toml` does not exist
- **THEN** `log.level` is `info`

#### Scenario: Argv wins over env and file
- **WHEN** `config.toml` sets `[server] port = 5001`, `LIVESPEC_PORT=5002` is set and the arguments are `--port 5003`
- **THEN** `server.port` is 5003

#### Scenario: Env wins over the file
- **WHEN** `config.toml` sets `[log] level = "warn"` and `LIVESPEC_LOG_LEVEL=debug` is set
- **THEN** `log.level` is `debug`

#### Scenario: The file wins over the default
- **WHEN** `config.toml` sets `[telemetry] dsn = "https://key@errors.example/1"` and no argument or variable sets the DSN
- **THEN** `telemetry.dsn` is `https://key@errors.example/1`

#### Scenario: The file is read from the data directory
- **WHEN** `LIVESPEC_DATA_DIR=<d>` is set and `<d>/config.toml` sets `[log] level = "error"`
- **THEN** `log.level` is `error`

### Requirement: Validation names the source and field
Every value from every source SHALL be validated before the `AppConfig` is returned. Loading MUST fail with an error listing every invalid value, one per line, as `<source>: <field path> <reason>`. The source is the argument (`argv` when unknown or malformed), the variable name or `config.toml`; the path is the dotted file key. TOML syntax errors MUST use source `config.toml`. Unknown keys in `config.toml` MUST be ignored.

#### Scenario: Out-of-range value in the file
- **WHEN** `config.toml` contains `[telemetry] traces_sample_rate = 2`
- **THEN** loading fails with a message containing `config.toml: telemetry.traces_sample_rate`

#### Scenario: Invalid environment variable
- **WHEN** `LIVESPEC_LOG_LEVEL=verbose` is set
- **THEN** loading fails with a message containing `LIVESPEC_LOG_LEVEL: log.level`

#### Scenario: Several invalid values are all reported
- **WHEN** the arguments are `--port 70000` and `config.toml` sets `[log] level = 3`
- **THEN** the error message contains both `--port: server.port` and `config.toml: log.level`

#### Scenario: Malformed file
- **WHEN** `config.toml` is not valid TOML
- **THEN** loading fails with a message starting with `config.toml:`

#### Scenario: Unknown keys are ignored
- **WHEN** `config.toml` contains `[future] x = 1` and `[log] colour = "auto"`
- **THEN** loading succeeds with the defaults for every unset setting

### Requirement: Config file store
The package SHALL provide a store for `<data dir>/config.toml` with read and write. Read MUST return the file's settings, empty when the file is missing. Write MUST apply a patch (a value sets a key, `null` removes it), validate the result, and keep comments and unknown keys and sections. An invalid result, or an existing file that is not valid TOML, MUST fail the operation with a `config.toml:` error and leave the file untouched.

#### Scenario: Comments and unknown keys survive a write
- **WHEN** `config.toml` holds a comment line, `[future] x = 1`, and `[telemetry] dsn = "https://a@e.example/1"`, and the patch sets `telemetry.dsn` to `https://b@e.example/1`
- **THEN** the file holds the new DSN, the comment line and `[future] x = 1`

#### Scenario: Invalid write is refused
- **WHEN** a patch sets `telemetry.traces_sample_rate` to 2
- **THEN** the write fails naming `telemetry.traces_sample_rate` and the file content is unchanged

#### Scenario: Removing a key
- **WHEN** `config.toml` sets `[log] level = "warn"` and the patch sets `log.level` to `null`
- **THEN** the file no longer sets `log.level`, and a following load resolves `log.level` to `info`

#### Scenario: Malformed file is not overwritten
- **WHEN** `config.toml` is not valid TOML and a valid patch is written
- **THEN** the write fails with a message starting with `config.toml:` and the file content is unchanged

### Requirement: Atomic private config write
An accepted write of the config file store SHALL replace `config.toml` atomically, by writing a temporary file in the same directory and renaming it over the target, so that the file is never seen truncated or half-written. The written file MUST have mode `0600`.

#### Scenario: Write sets mode 0600
- **WHEN** a valid patch is written to a missing `config.toml`, and again to an existing `config.toml` with mode `0644`
- **THEN** each time the file holds the patched setting and has mode `0600`

#### Scenario: Failure mid-write keeps the old file
- **WHEN** a write fails after the temporary file was created and before the rename
- **THEN** `config.toml` still holds its previous complete content and the temporary file is removed

### Requirement: Only the config package reads the process environment
Outside `@livespec/config`, no shipped source module of the workspace SHALL read `process.env`, `Bun.env`, `process.argv`, `Bun.argv` or `import.meta.env`, nor import SvelteKit's `$env` modules. Test files and design scripts are not shipped modules. The only exception is the vendored `packages/adapter-bun`, whose `envPrefix` guard reads the environment. A repository test MUST enforce this.

#### Scenario: Invariant holds on the repository
- **WHEN** the repository tests run
- **THEN** the invariant test finds no such read outside `packages/config/src` and `packages/adapter-bun`

#### Scenario: A violation is reported
- **WHEN** the invariant check is given a module under `apps/web/src` that reads `process.env.X`
- **THEN** it reports that module's path

### Requirement: Settings field names
Every setting that has a `config.toml` key SHALL have one settings field name, unique across sections, used by the settings view and the settings write. The field name MUST be the `AppConfig` property name, prefixed with `_` for a secret setting. `telemetry.dsn` MUST be the only secret setting, and `server.browser`, which has no file key, MUST have no field name.

#### Scenario: The mapping is complete and unique
- **WHEN** the settings view is read with nothing configured
- **THEN** its fields and paths are exactly `port` (`server.port`), `open` (`server.open`), `databasePath` (`storage.database_path`), `busyTimeoutMs` (`storage.busy_timeout_ms`), `_dsn` (`telemetry.dsn`), `environment` (`telemetry.environment`), `release` (`telemetry.release`), `tracesSampleRate` (`telemetry.traces_sample_rate`), `logs` (`telemetry.logs`), `level` (`log.level`), `teaConfig` (`forge.tea_config`) and `desktop` (`notifications.desktop`), and only `_dsn` is marked secret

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
