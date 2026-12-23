# adapter-bun-fork Specification

## Purpose

Defines the vendored thin fork of `@sveltejs/adapter-bun` 1.0.4 that serves the livespec web application. The fork lets the application own server start-up through an entry module, tolerates the application's own prefixed environment variables, and builds one executable with embedded assets. It keeps its divergence from upstream documented and reproducible.

## Requirements

### Requirement: Application-owned entry
The adapter SHALL accept an `entry` option naming a module resolved against the Vite root and bundled with the server code. The generated server module SHALL call its default export once with the adapter's `handler`, static `routes` and a `setOrigin` function, and MUST NOT call `Bun.serve`; the entry owns port, host and shutdown. `setOrigin` SHALL set the public origin the handler rewrites requests onto, taking precedence over the `ORIGIN` environment variable and over the origin derived from request headers; it MUST accept only an `http://` or `https://` URL, reduced to its origin, and MUST throw for any other value, leaving the public origin unchanged. A later valid call MUST replace the origin set by an earlier one. When the SvelteKit `paths.origin` setting is set, that setting MUST stay in effect: `setOrigin` still validates its argument but MUST NOT change the public origin. Without `entry`, the server MUST start as upstream 1.0.4 does, apart from env tolerance. A missing entry file MUST fail the build.

#### Scenario: Entry receives handler and routes
- **WHEN** an application is built with `entry` set and the server starts
- **THEN** the entry's default export is called once with a `handler` function, a `routes` object and a `setOrigin` function, and no server is started by the adapter

#### Scenario: Entry owns the listener and extra routes
- **WHEN** the entry calls `Bun.serve` with a port and hostname it chose, its own extra routes, the adapter's `routes`, and `handler` as `fetch`
- **THEN** the server listens on that port and hostname, the extra routes answer, and other requests are served by SvelteKit

#### Scenario: Entry sets the public origin
- **WHEN** the entry calls `setOrigin('http://127.0.0.1:4317')`, no `ORIGIN` or `PROTOCOL_HEADER` is configured, and a request for `/a` arrives with `Host: localhost:9999`
- **THEN** SvelteKit receives the request as `http://127.0.0.1:4317/a`

#### Scenario: Later entry origin replaces an earlier one
- **WHEN** the entry calls `setOrigin('http://127.0.0.1:4317')` and then `setOrigin('http://127.0.0.1:4318')`
- **THEN** SvelteKit receives requests with URL origin `http://127.0.0.1:4318`

#### Scenario: paths.origin stays in effect
- **WHEN** the application is built with `paths.origin` set to `https://paths.example` and the entry calls `setOrigin('http://127.0.0.1:4317')`
- **THEN** the call does not throw and SvelteKit receives requests with URL origin `https://paths.example`

#### Scenario: Entry origin overrides the ORIGIN variable
- **WHEN** `ORIGIN` is set to `https://example.com` and the entry calls `setOrigin('http://127.0.0.1:4317')`
- **THEN** SvelteKit receives requests with URL origin `http://127.0.0.1:4317`

#### Scenario: Invalid entry origin is refused
- **WHEN** the entry calls `setOrigin('ftp://127.0.0.1')` or `setOrigin('not a url')`
- **THEN** the call throws an error naming the value, and requests are still rewritten onto the origin in effect before the call

#### Scenario: Without a set origin the upstream derivation applies
- **WHEN** the entry never calls `setOrigin` and no `ORIGIN` or `PROTOCOL_HEADER` is configured
- **THEN** requests are rewritten onto `https://<host>` as upstream does

#### Scenario: Without an entry the upstream server starts
- **WHEN** an application is built without `entry`
- **THEN** the generated server starts through the upstream start-up module

#### Scenario: Missing entry fails the build
- **WHEN** `entry` names a file that does not exist and the application is built
- **THEN** the build fails with an error that names the missing path

### Requirement: Unknown prefixed variables are tolerated
With `envPrefix` set, the generated server SHALL start when the environment holds variables with that prefix that the adapter does not recognize, and SHALL ignore them. Recognized prefixed variables MUST keep their upstream meaning and validation.

#### Scenario: Unknown LIVESPEC variable does not abort start-up
- **WHEN** the application is built with `envPrefix: 'LIVESPEC_'` and started with `LIVESPEC_UNKNOWN_SETTING=1` in the environment
- **THEN** the server starts and serves requests

#### Scenario: Known variables are still validated
- **WHEN** an application built with `envPrefix: 'LIVESPEC_'` and `entry` starts with a recognized request-handling variable holding an invalid value, such as `LIVESPEC_XFF_DEPTH=0`
- **THEN** start-up fails with the upstream error naming `LIVESPEC_XFF_DEPTH`

### Requirement: Single executable with embedded assets
With `buildOptions.compile` set, the adapter SHALL produce one executable that embeds the server code and every client and prerendered asset, so that it runs from a directory holding only the executable, with no `node_modules`. This MUST hold with and without `entry`. The adapter SHALL bundle the executable in the build process and MUST find the files it wrote just before bundling, even while another build runs in the same process.

#### Scenario: Executable runs from an empty directory
- **WHEN** the executable is copied alone into an empty directory and run there
- **THEN** the server starts and `/` returns the rendered page

#### Scenario: Embedded static assets are served
- **WHEN** the running executable is asked for a client asset under `/_app/immutable/`
- **THEN** it returns the asset with status 200 and the asset's content

#### Scenario: Freshly written files are found
- **WHEN** a build in the same process has already read the output directory, another build is still running, and the adapter then writes its generated module and bundles the executable
- **THEN** the build succeeds and the executable exists

#### Scenario: Bundler errors are reported
- **WHEN** the server code imports a file that does not exist and the executable is built
- **THEN** the build fails and logs the bundler's message naming that file

### Requirement: Documented divergence from upstream
The package README SHALL list every change from upstream `@sveltejs/adapter-bun` 1.0.4, name the files each change touches, document the `entry` option and its contract, and give the steps to rebase the fork onto a newer upstream release. The diff against the pristine upstream files MUST be reproducible from the README alone.

#### Scenario: README documents the fork
- **WHEN** `packages/adapter-bun/README.md` is read
- **THEN** it names the upstream version, lists each changed file with its reason, documents the `entry` option, and gives numbered rebase steps

#### Scenario: Upstream diff is reproducible
- **WHEN** a contributor follows the README to diff `packages/adapter-bun` against the upstream 1.0.4 tarball identified by its integrity hash
- **THEN** the diff touches only the files the README lists, excluding the fork's tests, README and the type declaration of the virtual entry module

### Requirement: Web application served through the fork
`task build:web` SHALL build the web application through the fork, with `envPrefix` `LIVESPEC_`, `buildOptions.compile` and `entry` set to the application's entry module, into one executable compiled ahead of time. The executable MUST NOT load `.env` or `bunfig.toml` files from the directory it is started in, and the errors it reports MUST name the server module each stack frame comes from. The entry's detailed behaviour (arguments, single instance, request checks, browser launch, shutdown hooks) is specified by the `app-daemon` capability; the scenarios below only show that the built executable runs that entry. The placeholder's `LIVESPEC_PORT` variable is replaced by the `--port` argument.

#### Scenario: App entry chooses the port
- **WHEN** the built executable starts with `--no-open --port <n>` and port `n` free
- **THEN** it prints `Listening on http://127.0.0.1:<n>/` with that port and answers requests there

#### Scenario: App entry picks a free port by default
- **WHEN** the built executable starts with `--no-open` and no `--port`, and port 4317 is free
- **THEN** it prints `Listening on http://127.0.0.1:4317/` and answers requests there

#### Scenario: Health route is served by the entry
- **WHEN** `GET /_livespec/health` is requested from the running executable with `Host: 127.0.0.1:<port>`
- **THEN** the response has status 200 and body `ok`

#### Scenario: Signal stops the server
- **WHEN** the running executable receives SIGTERM
- **THEN** it stops accepting connections and exits with status 0

#### Scenario: Working directory .env is ignored
- **WHEN** the built executable starts with `--no-open` in a directory whose `.env` sets `LIVESPEC_LOG_LEVEL=verbose`, a value that would stop start-up, and the process environment sets only the data directory
- **THEN** it prints `Listening on` and serves requests

#### Scenario: Working directory bunfig.toml is ignored
- **WHEN** the built executable starts with `--no-open` in a directory whose `bunfig.toml` preloads a script
- **THEN** it prints `Listening on` and the script does not run

#### Scenario: Web build compiles ahead of time
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts that the web build configuration enables ahead-of-time compilation

#### Scenario: Reported error names its source
- **WHEN** a remote function fails in the built executable with telemetry on
- **THEN** the stack of the reported error names the server module built from that function's file, not only the compiled bundle

### Requirement: Vendored adapter package exempt from lint and format
The repository SHALL contain the workspace package `packages/adapter-bun`, named `@livespec/adapter-bun`, holding the source of `@sveltejs/adapter-bun` 1.0.4 together with the upstream MIT license file. Its `package.json` MUST declare `"license": "SEE LICENSE IN LICENSE.md"` and exact versions for its dependencies and peer dependencies. By owner decision the whole package is exempt from the repository lint and format checks, because it is a fork of an outside project; the exemption MUST be declared in the root `.oxlintrc.json` and `bunfig.toml`, and the package MUST NOT contain a lint or format configuration file of its own.

#### Scenario: Package is a workspace
- **WHEN** `bun install` completes
- **THEN** `@livespec/adapter-bun` is linked as a workspace and `apps/web` resolves it through a `workspace:` dependency

#### Scenario: Upstream license is kept
- **WHEN** `packages/adapter-bun` is listed
- **THEN** it contains the upstream MIT `LICENSE` file, and its README names that file as the license of the vendored code

#### Scenario: Vendored files are exempt
- **WHEN** a file under `packages/adapter-bun` contains a lint error and is not formatted, and `task lint:ts` and `task lint:format` run
- **THEN** neither reports that file

#### Scenario: Exemption is declared in the root configuration
- **WHEN** `task test:unit` runs
- **THEN** a repository test fails if `packages/adapter-bun` contains a lint or format configuration file, or if `.oxlintrc.json` or the `[fmt]` section of `bunfig.toml` does not list the package as ignored
