# app-daemon Specification

## Purpose

Defines the start-up of the `livespec` executable. One command runs one instance per user and data directory, opens the browser on it, and keeps running when tabs close. It listens on one fixed loopback port; the local API is protected by `Host` and `Origin` checks only, with no browser token, and later modules stop in order through shutdown hooks.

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
- **THEN** it prints `Listening on http://127.0.0.1:<n>/`, prints the app URL `http://127.0.0.1:<n>/`, and runs no browser command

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
Only one application instance SHALL run per data directory. It MUST record its process id and port in an instance file there, readable only by the user, and remove it on shutdown. The instance file MUST NOT hold an access token. A `token` field written by an older version MUST be ignored rather than make the file invalid. A launch that finds a live instance MUST NOT start a server: it opens a tab on that instance's app URL `http://127.0.0.1:<port>/` (or prints it with `--no-open`) and exits 0. An instance file whose process is dead or whose port fails the health route MUST be replaced.

#### Scenario: Second launch reuses the running instance
- **WHEN** an instance is running and `livespec` is launched again with the same data directory
- **THEN** the second process opens `http://127.0.0.1:<port>/` of the running instance, exits with status 0, and no second server listens

#### Scenario: Stale instance file is replaced
- **WHEN** the instance file names a process that is not running, or a running process whose recorded port does not answer `GET /_livespec/health` with `ok`, and `livespec` is launched
- **THEN** the new process starts a server and rewrites the instance file with its own process id and port

#### Scenario: Instance file is private
- **WHEN** an instance is running
- **THEN** its instance file has mode `0600`

#### Scenario: Instance file holds no token
- **WHEN** an instance is running
- **THEN** its instance file holds its process id and port and no token

#### Scenario: Instance file from an older version
- **WHEN** the instance file holds `{ "pid": <live pid>, "port": <p>, "token": "x" }`, port `p` answers the health route, and `livespec --no-open` is launched
- **THEN** it prints `http://127.0.0.1:<p>/` and exits with status 0

#### Scenario: Second launch with --no-open or --port
- **WHEN** an instance is running and `livespec --no-open --port <m>` is launched with the same data directory
- **THEN** no browser command runs, the running instance's app URL is printed, `--port` is ignored, and the process exits with status 0

#### Scenario: Launch during another instance's start-up
- **WHEN** `livespec` is launched while the instance file exists for a live process that has not yet recorded its port
- **THEN** the launcher waits up to 5 seconds for the port and then behaves as a second launch, or fails with a non-zero status if no port is recorded in time

### Requirement: Host and Origin checks
Every request, the health route and `/mcp` included, SHALL be refused with status 403 unless its `Host` header is exactly `127.0.0.1:<port>` or `localhost:<port>` of the running server. A request with an `Origin` header MUST be refused with status 403 unless the header is exactly `http://127.0.0.1:<port>` or `http://localhost:<port>`. `Origin: null` is refused, and a request without `Origin` passes this check. No other access check SHALL apply to browser requests: no token, cookie or 401.

A `GET` or `HEAD` request with `Host: localhost:<port>` MUST be answered with a 307 to `http://127.0.0.1:<port>` followed by the same path and query, so the application keeps one origin. This rule has two exceptions: `GET /_livespec/health` and requests whose path is exactly `/mcp` are answered on either host without a redirect. `/mcp` stays authenticated by its session token, as the `mcp-server` capability defines.

Once the port is bound and before any request reaches the application, the application SHALL see `http://127.0.0.1:<port>` as its public origin. A request on `127.0.0.1` that passes these checks, whatever its method, MUST NOT be refused as cross-site by the application.

#### Scenario: Foreign Origin is refused
- **WHEN** a request carries `Origin: https://evil.example`
- **THEN** the response has status 403

#### Scenario: Rebound Host is refused
- **WHEN** a request carries `Host: evil.example:<port>`
- **THEN** the response has status 403

#### Scenario: Opaque Origin is refused
- **WHEN** a request carries `Origin: null`
- **THEN** the response has status 403

#### Scenario: Request without Origin passes
- **WHEN** a top-level navigation `GET /` carries `Host: 127.0.0.1:<port>` and no `Origin` header, with no cookie
- **THEN** it is served by the application

#### Scenario: Old tokened link is served
- **WHEN** `GET /?t=abc` carries `Host: 127.0.0.1:<port>` and no cookie
- **THEN** it is served by the application and no cookie is set

#### Scenario: Same-origin request passes
- **WHEN** a request carries `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>`
- **THEN** it is served by the application

#### Scenario: Same-origin POST passes the application's CSRF check
- **WHEN** the executable runs without `LIVESPEC_ORIGIN` and a `POST` form submission carries `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>`
- **THEN** the request reaches the application and the response is not a 403 cross-site refusal

#### Scenario: localhost page load is redirected to 127.0.0.1
- **WHEN** `GET /changes?x=1` carries `Host: localhost:<port>`
- **THEN** the response has status 307 with `Location: http://127.0.0.1:<port>/changes?x=1`

#### Scenario: localhost HEAD is redirected
- **WHEN** `HEAD /x` carries `Host: localhost:<port>`
- **THEN** the response has status 307 with `Location: http://127.0.0.1:<port>/x`

#### Scenario: Redirect stays on the loopback origin
- **WHEN** `GET //evil.com/x` carries `Host: localhost:<port>`
- **THEN** the response has status 307 with `Location: http://127.0.0.1:<port>//evil.com/x`

#### Scenario: localhost on another port is refused
- **WHEN** a request carries `Host: localhost:<other port>`
- **THEN** the response has status 403

#### Scenario: localhost Origin passes the check
- **WHEN** `POST /mcp` carries `Host: localhost:<port>` and `Origin: http://localhost:<port>`
- **THEN** the Host and Origin checks pass and the request reaches the MCP handler

#### Scenario: MCP GET on localhost is not redirected
- **WHEN** `GET /mcp` carries `Host: localhost:<port>`
- **THEN** the request reaches the MCP handler, which answers 405 with `Allow: POST` (or 401 without a valid bearer token), and no 307 is sent

#### Scenario: Non-GET request on localhost is not redirected
- **WHEN** `POST /x` carries `Host: localhost:<port>` and no `Origin`
- **THEN** the guard neither redirects nor refuses it and the request reaches the application

#### Scenario: Health route on localhost
- **WHEN** `GET /_livespec/health` carries `Host: localhost:<port>` and no token
- **THEN** the response has status 200 and body `ok`

#### Scenario: MCP endpoint keeps the Host and Origin checks
- **WHEN** `POST /mcp` is requested with `Origin: https://evil.example`
- **THEN** the response has status 403

#### Scenario: MCP endpoint is served through the guard
- **WHEN** the running executable gets `POST /mcp` with `Host: 127.0.0.1:<port>` or `Host: localhost:<port>`, no `Origin` and no `Authorization` header, and the `/mcp` route's delegate gets a `tools/list` request with a bearer token issued for a live session
- **THEN** the executable answers 401 with `WWW-Authenticate: Bearer` from the MCP handler, and the delegate answers the `tools/list` request with status 200

#### Scenario: Application sees the loopback origin
- **WHEN** the daemon has bound port `<port>` on a fresh start
- **THEN** it sets the application's public origin to `http://127.0.0.1:<port>` before it prints the URL or opens the browser

#### Scenario: Second launch does not set an origin
- **WHEN** `livespec` starts while another instance is running
- **THEN** it sets no public origin, since it serves no requests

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

### Requirement: Loopback listener on a fixed port
The server SHALL listen only on `127.0.0.1`, on one port: the configured port (`--port`, `LIVESPEC_PORT` or `[server] port`) when set, else 4317. It MUST NOT move to another port. When the port is in use (`EADDRINUSE`), start-up MUST stop with a non-zero status and a message naming the port. It MUST print `Listening on http://127.0.0.1:<port>/` as its first line of standard output.

#### Scenario: Default port
- **WHEN** `livespec` starts without `--port` and port 4317 is free
- **THEN** it listens on `127.0.0.1:4317`

#### Scenario: Default port in use is fatal
- **WHEN** port 4317 is held by another process and `livespec` starts without `--port`
- **THEN** it exits with a non-zero status and an error naming port 4317, and listens on no other port

#### Scenario: Requested port in use is fatal
- **WHEN** `livespec --port <n>` starts while port `n` is in use
- **THEN** it exits with a non-zero status and an error naming port `n`

#### Scenario: Not reachable on other interfaces
- **WHEN** the server is running
- **THEN** it accepts connections on `127.0.0.1` only

### Requirement: Browser launch with the app URL
Unless `--no-open` is given, once listening the application SHALL open the app URL `http://127.0.0.1:<port>/` as a detached process with `open` (macOS), `xdg-open` (Linux) or the `LIVESPEC_BROWSER` command when set. A failed launch MUST be logged with the URL and MUST NOT stop the application. With `--no-open` the URL MUST be printed. The URL MUST NOT carry a token or any query parameter. Closing browser tabs MUST NOT stop the application.

#### Scenario: Browser is opened with the app URL
- **WHEN** `livespec` starts without `--no-open`
- **THEN** the browser command is run once with `http://127.0.0.1:<port>/`

#### Scenario: Failed browser launch is not fatal
- **WHEN** the browser command does not exist or exits non-zero
- **THEN** an error naming the URL is logged and the server keeps answering requests

#### Scenario: No browser with --no-open
- **WHEN** `livespec --no-open` starts
- **THEN** no browser command runs and `http://127.0.0.1:<port>/` is printed

### Requirement: Live streams stay open while idle
The listener SHALL be created with an explicit `idleTimeout` of 120 seconds, so a slow response is not cut at Bun's default of 10 seconds. A response with `content-type: text/event-stream` MUST NOT be closed by the server for being idle: the server SHALL write a `: heartbeat` SSE comment after 15 seconds without any chunk, and the 15-second timer SHALL restart on every chunk. When the client closes the connection, the server SHALL abort the request's `signal` and stop writing heartbeats. The heartbeat MUST NOT alter chunks the stream already produces.

#### Scenario: Stream quiet for 20 seconds stays open
- **WHEN** a client opens a live stream through the compiled binary and receives nothing but heartbeats for 20 seconds
- **THEN** the connection is still open and at least one `: heartbeat` comment was received

#### Scenario: Closing the stream aborts the request signal
- **WHEN** the client closes a live stream
- **THEN** the request's `signal` is aborted and the server-side generator stops

#### Scenario: Slow non-stream response is not cut at 10 seconds
- **WHEN** a non-stream response takes 12 seconds to complete through the daemon's listener
- **THEN** it completes and is not reset

#### Scenario: Heartbeat stops after the stream ends
- **WHEN** a stream completes, fails or is cancelled
- **THEN** no further heartbeat is written and no timer stays pending

#### Scenario: Heartbeat timer restarts on data
- **WHEN** a stream yields a chunk 10 seconds after the previous chunk
- **THEN** no heartbeat is written before 15 seconds have passed since that chunk

#### Scenario: Chunks pass through unchanged
- **WHEN** a stream yields chunks with the wrapper in place
- **THEN** the bytes and order of those chunks equal what the source produced

#### Scenario: Non-stream response keeps no heartbeat
- **WHEN** a response is not `text/event-stream`
- **THEN** its body is returned unchanged with no heartbeat

### Requirement: Host and Origin checks apply to remote and live requests
A remote function `POST` to `/_app/remote/<id>` and a live `GET` of an event stream SHALL be refused with status 403 when `Host` is not `127.0.0.1:<port>` or `localhost:<port>` of the running server, or when `Origin` is present and is not `http://127.0.0.1:<port>` or `http://localhost:<port>`. This restates `Host and Origin checks` for these two request kinds so they are tested at the daemon boundary. The same requests with `Host: 127.0.0.1:<port>` and no `Origin` or an allowed `Origin` MUST reach the application; a live `GET` on `localhost:<port>` is redirected as `Host and Origin checks` defines. No cookie is required or checked.

#### Scenario: Remote POST with foreign Origin is refused
- **WHEN** `POST /_app/remote/<id>` carries `Origin: https://evil.example`
- **THEN** the response has status 403 and the application is not called

#### Scenario: Remote POST with foreign Host is refused
- **WHEN** `POST /_app/remote/<id>` carries `Host: evil.example:<port>`
- **THEN** the response has status 403 and the application is not called

#### Scenario: Live GET with foreign Origin or Host is refused
- **WHEN** a live `GET` carries a foreign `Origin` or a foreign `Host`
- **THEN** the response has status 403 and no stream is opened

#### Scenario: Same-origin remote POST is accepted without a cookie
- **WHEN** `POST /_app/remote/<id>` carries `Host: 127.0.0.1:<port>`, `Origin: http://127.0.0.1:<port>` and no cookie
- **THEN** the application handles it

#### Scenario: Same-origin live GET is accepted without a cookie
- **WHEN** a live `GET` carries `Host: 127.0.0.1:<port>` and no cookie
- **THEN** the application opens the stream

### Requirement: Failed clean-up of a failed start
When start-up fails after the instance was acquired, stopping the server, disposing the container and releasing the instance SHALL each be tried. A step that fails SHALL be reported on stderr with its name and MUST NOT stop the other steps. The error that stopped the start SHALL be printed, and the process SHALL exit with status 1.

#### Scenario: Server cannot be stopped
- **WHEN** start-up fails with `E` after the server listens, and stopping the server and disposing the container fail too
- **THEN** stderr names both failed steps and `E`, the instance is released, and the process exits with status 1

#### Scenario: Instance file cannot be read
- **WHEN** start-up fails with `E` and the instance file cannot be read for a reason other than being absent
- **THEN** stderr names the failed release and `E`, and the process exits with status 1

### Requirement: Instance files that cannot be read
Only an absent instance file or takeover lock SHALL count as missing when the application gives it up. A takeover lock that cannot be read or removed SHALL be reported on stderr, and MUST NOT fail the launch or replace its error. An instance file that cannot be read during shutdown SHALL be reported on stderr, and the process SHALL still exit with status 0.

#### Scenario: Takeover lock cannot be read
- **WHEN** a launch replaced a stale instance file and its own takeover lock cannot be read afterwards
- **THEN** stderr names the lock's failed release and the launch goes on

#### Scenario: Instance file cannot be read at shutdown
- **WHEN** the application receives `SIGTERM` and its instance file cannot be read
- **THEN** stderr names the failed clean-up and the process exits with status 0
