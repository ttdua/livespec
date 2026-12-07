## MODIFIED Requirements

### Requirement: Command-line arguments
The `livespec` executable SHALL take its start-up settings from the `AppConfig` defined by the `app-config` capability, and SHALL NOT read arguments or environment variables itself. It SHALL accept `--no-open`, which skips the browser launch, and `--port <n>`, which requires the listener to use port `n` (an integer from 1 to 65535). The same settings from a lower-priority source (`LIVESPEC_PORT`, `LIVESPEC_OPEN`, or `[server]` `port`/`open` in `config.toml`) MUST have the same effect as the flags, including where other requirements of this capability name `--port` or `--no-open`. An unknown argument or any invalid configuration value, from any source, MUST make the executable exit with status 2 and an error message on stderr naming the source and the field, without starting a server.

#### Scenario: Requested port is used
- **WHEN** `livespec --no-open --port <n>` starts with port `n` free
- **THEN** it prints `Listening on http://127.0.0.1:<n>/` and serves on that port

#### Scenario: Invalid arguments are refused
- **WHEN** `livespec --port 70000` or `livespec --bogus` runs
- **THEN** it exits with status 2, prints an error naming the argument, and no server starts

#### Scenario: Port from config.toml
- **WHEN** `<data dir>/config.toml` sets `[server] port = <n>` and `open = false`, port `n` is free, and `livespec` starts without arguments
- **THEN** it prints `Listening on http://127.0.0.1:<n>/`, prints the tokened URL, and runs no browser command

#### Scenario: Port from the environment in use is fatal
- **WHEN** `LIVESPEC_PORT=<n>` is set, port `n` is in use, and `livespec` starts without arguments
- **THEN** it exits with a non-zero status and an error naming port `n`

#### Scenario: Invalid config.toml stops start-up
- **WHEN** `<data dir>/config.toml` contains `[telemetry] traces_sample_rate = 2` and `livespec` starts
- **THEN** it exits with status 2, stderr contains `config.toml: telemetry.traces_sample_rate`, and no server starts
