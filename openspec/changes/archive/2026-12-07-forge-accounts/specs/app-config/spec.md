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
