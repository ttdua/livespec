## ADDED Requirements

### Requirement: Setting value rules
Values SHALL satisfy these rules: `server.port` an integer 1..65535; `server.open` and `telemetry.logs` booleans (TOML booleans in the file; `true`, `false`, `1`, `0` in variables); `storage.busy_timeout_ms` an integer of at least 5000; `telemetry.dsn` an http(s) URL; `telemetry.traces_sample_rate` a number 0..1; `log.level` one of debug, info, warn, error; other settings non-empty strings. A relative `storage.database_path` MUST resolve against the data directory.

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

#### Scenario: Removed notification setting is ignored
- **WHEN** `config.toml` sets `[notifications] desktop = "off"` and `LIVESPEC_NOTIFICATIONS_DESKTOP=maybe` is set
- **THEN** loading succeeds and the `AppConfig` has no `notifications` section

## MODIFIED Requirements

### Requirement: AppConfig value
The `@livespec/config` package SHALL provide one typed `AppConfig` value. It holds the resolved data directory and the sections `server` (port, open, browser command), `storage` (database path, busy timeout), `telemetry` (DSN, environment, release, traces sample rate, logs on/off), `log` (level) and `forge` (tea config path, tea config lookup paths). `forge.teaConfigPaths` MUST be `[forge.teaConfig]` when the tea config path is set, and otherwise tea's own lookup order: `<XDG config home>/tea/config.yml`, then `<home>/.tea/tea.yml`, where the XDG config home is `XDG_CONFIG_HOME` when set and non-empty, else `<home>/Library/Application Support` on macOS and `<home>/.config` elsewhere; `<home>` is the home directory of the process input. A relative `forge.tea_config` MUST resolve against the data directory. The loader MUST build it once per start and return it deeply frozen, so that assigning to any of its properties fails.

#### Scenario: Defaults when nothing is configured
- **WHEN** the configuration is loaded on Linux with no arguments, no `LIVESPEC_*` variables other than `LIVESPEC_DATA_DIR=<d>`, and no `<d>/config.toml`
- **THEN** `server.port` is unset, `server.open` is true, `server.browser` is `xdg-open`, `storage.databasePath` is `<d>/livespec.db`, `storage.busyTimeoutMs` is 5000, `telemetry.dsn` is unset, `telemetry.environment` is `production`, `telemetry.tracesSampleRate` is 1, `telemetry.logs` is true, `log.level` is `info` and `forge.teaConfig` is unset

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

### Requirement: Settings field names
Every setting that has a `config.toml` key SHALL have one settings field name, unique across sections, used by the settings view and the settings write. The field name MUST be the `AppConfig` property name, prefixed with `_` for a secret setting. `telemetry.dsn` MUST be the only secret setting, and `server.browser`, which has no file key, MUST have no field name.

#### Scenario: The mapping is complete and unique
- **WHEN** the settings view is read with nothing configured
- **THEN** its fields and paths are exactly `port` (`server.port`), `open` (`server.open`), `databasePath` (`storage.database_path`), `busyTimeoutMs` (`storage.busy_timeout_ms`), `_dsn` (`telemetry.dsn`), `environment` (`telemetry.environment`), `release` (`telemetry.release`), `tracesSampleRate` (`telemetry.traces_sample_rate`), `logs` (`telemetry.logs`), `level` (`log.level`) and `teaConfig` (`forge.tea_config`), and only `_dsn` is marked secret

## REMOVED Requirements

### Requirement: Setting rules

**Reason**: `notifications.desktop` is removed. Replaced by *Setting value rules*, which keeps every other rule and scenario and drops the scenario *Desktop notifications from each source*.

**Migration**: None. A leftover value is ignored.
