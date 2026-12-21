## MODIFIED Requirements

### Requirement: Vendored adapter package
The repository SHALL contain the workspace package `packages/adapter-bun`, named `@livespec/adapter-bun`, holding the source of `@sveltejs/adapter-bun` 1.0.3 together with the upstream MIT license file. Its `package.json` MUST declare `"license": "SEE LICENSE IN LICENSE.md"` and exact versions for its dependencies and peer dependencies, and the package files MUST pass the repository lint and format checks.

#### Scenario: Package is a workspace
- **WHEN** `bun install` completes
- **THEN** `@livespec/adapter-bun` is linked as a workspace and `apps/web` resolves it through a `workspace:` dependency

#### Scenario: Upstream license is kept
- **WHEN** `packages/adapter-bun` is listed
- **THEN** it contains the upstream MIT `LICENSE` file, and its README names that file as the license of the vendored code

#### Scenario: Vendored files pass the gate
- **WHEN** `task lint:ts` and `task lint:format` run
- **THEN** neither reports a file under `packages/adapter-bun`

### Requirement: Web application served through the fork
`task build:web` SHALL build the web application through the fork, with `envPrefix` `LIVESPEC_`, `buildOptions.compile` and `entry` set to the application's entry module, into one executable. The entry's detailed behaviour (arguments, single instance, request checks, browser launch, shutdown hooks) is specified by the `app-daemon` capability; the scenarios below only show that the built executable runs that entry. The placeholder's `LIVESPEC_PORT` variable is replaced by the `--port` argument.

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
