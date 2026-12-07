# @livespec/config

Typed, frozen `AppConfig` for livespec. Sources by precedence: argv, `LIVESPEC_*` environment, `<data dir>/config.toml`, defaults. Every invalid value is reported as `<source>: <path> <reason>` in one `ConfigError` (exit status 2).

- `loadAppConfig(readProcessInput())`: the only reader of process arguments and environment.
- `@livespec/config/testing`: `testAppConfig()` for tests.
