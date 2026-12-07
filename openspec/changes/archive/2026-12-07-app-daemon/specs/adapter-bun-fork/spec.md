## MODIFIED Requirements

### Requirement: Web application served through the fork
`bun run build` SHALL build the web application through the fork, with `envPrefix` `LIVESPEC_`, `buildOptions.compile` and `entry` set to the application's entry module, into one executable. The entry's detailed behaviour (arguments, single instance, request checks, browser launch, shutdown hooks) is specified by the `app-daemon` capability; the scenarios below only show that the built executable runs that entry. The placeholder's `LIVESPEC_PORT` variable is replaced by the `--port` argument.

#### Scenario: App entry chooses the port
- **WHEN** the built executable starts with `--no-open --port <n>` and port `n` free
- **THEN** it prints `Listening on http://127.0.0.1:<n>/` with that port and answers requests there

#### Scenario: App entry picks a free port by default
- **WHEN** the built executable starts with `--no-open` and no `--port`
- **THEN** it listens on `127.0.0.1` on a non-zero port and prints that URL

#### Scenario: Health route is served by the entry
- **WHEN** `GET /_livespec/health` is requested from the running executable with `Host: 127.0.0.1:<port>`
- **THEN** the response has status 200 and body `ok`

#### Scenario: Signal stops the server
- **WHEN** the running executable receives SIGTERM
- **THEN** it stops accepting connections and exits with status 0
