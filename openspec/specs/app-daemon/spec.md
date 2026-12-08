# app-daemon Specification

## Purpose

Defines the start-up of the `livespec` executable. One command runs one instance per user and data directory, opens the browser on it, and keeps running when tabs close. The local API on `127.0.0.1` is protected by a per-run token and by `Host` and `Origin` checks, and later modules stop in order through shutdown hooks.

## Requirements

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

### Requirement: Application data directory
The application SHALL use a per-user data directory: `LIVESPEC_DATA_DIR` when that variable is set; otherwise `~/Library/Application Support/livespec` on macOS, and on Linux `$XDG_DATA_HOME/livespec` when `XDG_DATA_HOME` is set, else `~/.local/share/livespec`. It MUST create the directory if missing, readable and writable only by the user.

#### Scenario: Default directory per OS
- **WHEN** the data directory is resolved without `LIVESPEC_DATA_DIR` for home `/home/u` on Linux with no `XDG_DATA_HOME`, and for home `/Users/u` on macOS
- **THEN** the results are `/home/u/.local/share/livespec` and `/Users/u/Library/Application Support/livespec`

#### Scenario: Override and creation
- **WHEN** the executable starts with `LIVESPEC_DATA_DIR` naming a directory that does not exist
- **THEN** the directory is created with mode `0700` and the application keeps its files there

### Requirement: Single instance
Only one application instance SHALL run per data directory; it MUST record its process id, port and token in an instance file there, readable only by the user, and remove it on shutdown. A launch that finds a live instance MUST NOT start a server: it opens a tab on that instance's tokened URL (prints it with `--no-open`) and exits 0. An instance file whose process is dead or whose port fails the health route MUST be replaced.

#### Scenario: Second launch reuses the running instance
- **WHEN** an instance is running and `livespec` is launched again with the same data directory
- **THEN** the second process opens `http://127.0.0.1:<port>/?t=<token>` of the running instance, exits with status 0, and no second server listens

#### Scenario: Stale instance file is replaced
- **WHEN** the instance file names a process that is not running, or a running process whose recorded port does not answer `GET /_livespec/health` with `ok`, and `livespec` is launched
- **THEN** the new process starts a server and rewrites the instance file with its own process id, port and token

#### Scenario: Instance file is private
- **WHEN** an instance is running
- **THEN** its instance file has mode `0600`

#### Scenario: Second launch with --no-open or --port
- **WHEN** an instance is running and `livespec --no-open --port <m>` is launched with the same data directory
- **THEN** no browser command runs, the running instance's tokened URL is printed, `--port` is ignored, and the process exits with status 0

#### Scenario: Launch during another instance's start-up
- **WHEN** `livespec` is launched while the instance file exists for a live process that has not yet recorded its port
- **THEN** the launcher waits up to 5 seconds for the port and then behaves as a second launch, or fails with a non-zero status if no port is recorded in time

### Requirement: Loopback listener with a free port
The server SHALL listen only on `127.0.0.1`. Without `--port`, it MUST try port 4317 first, then the next ports, then an OS-assigned port, moving on whenever binding fails with `EADDRINUSE`, and MUST print `Listening on http://127.0.0.1:<port>/` as its first line of standard output. With `--port`, a port in use MUST stop start-up with a non-zero status and a message naming the port.

#### Scenario: Preferred port by default
- **WHEN** `livespec` starts without `--port` and port 4317 is free
- **THEN** it listens on `127.0.0.1:4317`

#### Scenario: Busy port is skipped
- **WHEN** port 4317 is held by another process and `livespec` starts without `--port`
- **THEN** it listens on a different port on `127.0.0.1` and prints that URL

#### Scenario: Requested port in use is fatal
- **WHEN** `livespec --port <n>` starts while port `n` is in use
- **THEN** it exits with a non-zero status and an error naming port `n`

#### Scenario: Not reachable on other interfaces
- **WHEN** the server is running
- **THEN** it accepts connections on `127.0.0.1` only

### Requirement: Access token
Each run SHALL generate a new random token of at least 128 bits, compared in constant time. A request with a valid token cookie MUST be served. Otherwise a request whose `t` query parameter is the token MUST get, for GET and HEAD, a 303 to a relative URL without `t` that sets the token as an `HttpOnly`, `SameSite=Strict` cookie. Every other request MUST get 401, embedded assets included; only `GET /_livespec/health` and requests whose path is exactly `/mcp` (the MCP endpoint) are exempt. Requests to `/mcp` MUST pass the Host and Origin checks and are authenticated by their session token, as the `mcp-server` capability defines; the browser token cookie is neither required nor set for them.

#### Scenario: Request without the token is refused
- **WHEN** `GET /` or an embedded asset is requested without the token cookie or query parameter
- **THEN** the response has status 401

#### Scenario: Token in the URL becomes a cookie
- **WHEN** `GET /changes?x=1&t=<token>` is requested with the current token and no cookie
- **THEN** the response has status 303 with `Location: /changes?x=1` and sets an `HttpOnly`, `SameSite=Strict` cookie carrying the token, and a request to `/` with that cookie is served

#### Scenario: Token in the URL of a non-GET request
- **WHEN** `POST /?t=<token>` is requested with the current token and no cookie
- **THEN** the response has status 401 and no cookie is set

#### Scenario: Wrong token is refused
- **WHEN** a request carries a token that is not the current run's token, in the query or the cookie, and no valid cookie
- **THEN** the response has status 401 and no cookie is set

#### Scenario: Stale link with a valid cookie
- **WHEN** a request carries a valid token cookie and an outdated `t` parameter
- **THEN** it is served and the cookie is not changed

#### Scenario: Health route is open
- **WHEN** `GET /_livespec/health` is requested without a token
- **THEN** the response has status 200 and body `ok`

#### Scenario: MCP endpoint does not need the browser token
- **WHEN** `POST /mcp` is requested with `Host: 127.0.0.1:<port>`, no `Origin` header and no token cookie or query parameter
- **THEN** the request reaches the MCP handler instead of getting the browser token's 401, and no cookie is set

#### Scenario: MCP endpoint keeps the Host and Origin checks
- **WHEN** `POST /mcp` is requested with `Origin: https://evil.example`
- **THEN** the response has status 403

### Requirement: Host and Origin checks
Every request, the health route included, SHALL be refused with status 403 unless its `Host` header is exactly `127.0.0.1:<port>` of the running server. A request with an `Origin` header MUST be refused with status 403 unless the header is exactly `http://127.0.0.1:<port>`; `Origin: null` is refused, and a request without `Origin` passes this check. These checks MUST run before the token check. Once the port is bound and before any request reaches the application, the application SHALL see `http://127.0.0.1:<port>` as its public origin, so a request that passes these checks and the token check, whatever its method, MUST NOT be refused as cross-site by the application.

#### Scenario: Foreign Origin is refused
- **WHEN** a request with a valid token cookie carries `Origin: https://evil.example`
- **THEN** the response has status 403

#### Scenario: Rebound Host is refused
- **WHEN** a request with a valid token cookie carries `Host: evil.example:<port>`
- **THEN** the response has status 403

#### Scenario: Opaque Origin is refused
- **WHEN** a request with a valid token cookie carries `Origin: null`
- **THEN** the response has status 403

#### Scenario: Request without Origin passes
- **WHEN** a top-level navigation `GET /?t=<token>` carries `Host: 127.0.0.1:<port>` and no `Origin` header
- **THEN** the Host and Origin checks pass and the token check answers

#### Scenario: Same-origin request passes
- **WHEN** a request with a valid token cookie carries `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>`
- **THEN** it is served by the application

#### Scenario: Same-origin POST passes the application's CSRF check
- **WHEN** the executable runs without `LIVESPEC_ORIGIN` and a `POST` form submission with a valid token cookie carries `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>`
- **THEN** the request reaches the application and the response is not a 403 cross-site refusal

#### Scenario: Application sees the loopback origin
- **WHEN** the daemon has bound port `<port>` on a fresh start
- **THEN** it sets the application's public origin to `http://127.0.0.1:<port>` before it prints the URL or opens the browser

#### Scenario: Second launch does not set an origin
- **WHEN** `livespec` starts while another instance is running
- **THEN** it sets no public origin, since it serves no requests

### Requirement: Browser launch
Unless `--no-open` is given, once listening the application SHALL open `http://127.0.0.1:<port>/?t=<token>` as a detached process with `open` (macOS), `xdg-open` (Linux) or the `LIVESPEC_BROWSER` command when set. A failed launch MUST be logged with the URL and MUST NOT stop the application. With `--no-open` the URL MUST be printed. The token MUST NOT appear in output other than these URLs. Closing browser tabs MUST NOT stop the application.

#### Scenario: Browser is opened with the token
- **WHEN** `livespec` starts without `--no-open`
- **THEN** the browser command is run once with the tokened URL of the instance

#### Scenario: Failed browser launch is not fatal
- **WHEN** the browser command does not exist or exits non-zero
- **THEN** an error naming the URL is logged and the server keeps answering requests

#### Scenario: No browser with --no-open
- **WHEN** `livespec --no-open` starts
- **THEN** no browser command runs and the tokened URL is printed

### Requirement: Shutdown hooks
The application SHALL expose a registry where modules register named shutdown hooks. On the first SIGINT or SIGTERM it MUST stop accepting requests, run the hooks one at a time in registration order, log a failing hook and continue with the next, then dispose the app container (closing the store last), log a failing disposal and continue, emit `sveltekit:shutdown`, remove the instance file and exit with status 0. A second signal during shutdown MUST exit with status 1 at once. Registering a hook after shutdown has begun MUST fail.

#### Scenario: Hooks run in registration order
- **WHEN** hooks `a`, `b` and `c` are registered in that order and SIGINT or SIGTERM arrives
- **THEN** `a` completes before `b` starts and `b` completes before `c` starts, then the process exits with status 0

#### Scenario: A failing hook does not stop the others
- **WHEN** hook `b` throws during shutdown
- **THEN** the error is logged, `c` still runs, and the process exits with status 0

#### Scenario: Container is disposed after the hooks
- **WHEN** a hook is registered after the app container was built and SIGTERM arrives
- **THEN** the hook completes before the container's disposal starts, and the store is closed after every other app instance

#### Scenario: A failing disposal does not stop shutdown
- **WHEN** disposing the app container rejects during shutdown
- **THEN** the error is logged, `sveltekit:shutdown` is emitted, the instance file is removed and the process exits with status 0

#### Scenario: Second signal forces exit
- **WHEN** a hook is still running after the first signal and a second SIGINT or SIGTERM arrives
- **THEN** the process exits with status 1 at once

#### Scenario: Late registration fails
- **WHEN** a module registers a hook after shutdown has begun
- **THEN** the registration throws and the hook never runs

#### Scenario: Signal stops the executable
- **WHEN** the running executable receives SIGTERM
- **THEN** it stops accepting connections, its instance file is removed, and it exits with status 0

### Requirement: Application container at start-up
After it holds the single-instance lock and before it listens, the application SHALL build the app container through the composition root from its `AppConfig`, and SHALL serve requests with that container. A launch that finds a running instance MUST NOT build a container and MUST NOT open the database. If building the container fails, the application MUST release the instance, print the error on stderr, exit with status 1 and bind no port.

#### Scenario: First start creates the database and log
- **WHEN** the executable starts with a new data directory
- **THEN** `<data dir>/livespec.db` and `<data dir>/logs/livespec.log` exist while it runs

#### Scenario: Second launch does not open the database
- **WHEN** an instance is running and `livespec` is launched again with the same data directory
- **THEN** the second process builds no container and exits with status 0

#### Scenario: Container failure stops start-up
- **WHEN** building the container fails because the database path cannot be opened
- **THEN** the process prints the error, removes its instance file, exits with status 1 and no port is bound
