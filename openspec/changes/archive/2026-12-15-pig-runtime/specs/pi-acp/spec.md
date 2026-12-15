## ADDED Requirements

### Requirement: Runtime selection
`pi-acp` SHALL accept `--runtime <pi|pig>` (also `--runtime=<value>`), default `pi`, and SHALL run every session on the selected runtime (`pi --mode rpc` or `pig --mode rpc`) with the same arguments and behaviour. A missing or other runtime value, or any other argument, MUST print the help text to stderr and exit with code 2 without reading stdin. `initialize` SHALL answer the same result for both runtimes.

#### Scenario: Default runtime
- **WHEN** `pi-acp` is started with no arguments and the client opens a session
- **THEN** the session process is the discovered `pi` executable started with `--mode rpc`

#### Scenario: PiG runtime
- **WHEN** `pi-acp --runtime pig` is started and the client opens a session
- **THEN** the session process is the discovered `pig` executable started with `--mode rpc`, `--session-id <sessionId>` and the same tool, skill and name arguments pi would get

#### Scenario: Unknown runtime
- **WHEN** `pi-acp --runtime node` or `pi-acp --runtime` is run
- **THEN** it prints the help text to stderr and exits with code 2 without reading stdin

#### Scenario: PiG reviewer has no write tools on the wire
- **WHEN** `pi-acp --runtime pig` receives `session/new` with `_meta.piAcp.excludeTools` `["edit", "write"]` and no MCP servers
- **THEN** `pig` is started with `--exclude-tools` naming `edit`, `write` and `ask_user_question`, and with no `-e` argument

#### Scenario: PiG exits at startup
- **WHEN** `pi-acp --runtime pig` receives `session/new` and the `pig` process exits before answering
- **THEN** the adapter answers `-32005` with a message naming `pig` and the command in flight, and no session is opened

### Requirement: Go MCP bridge for PiG
Under the `pig` runtime, MCP servers SHALL reach the session through the prebuilt Go extension `pi-acp-pig-bridge`, loaded with `-e <path>` instead of the TypeScript bridge, so a PiG session needs neither Node nor Go at run time. The bridge path is `PI_ACP_PIG_BRIDGE`, else next to the running `pi-acp`. A missing bridge MUST fail a request with MCP servers with `-32005` naming the path and `PI_ACP_PIG_BRIDGE`; a request without MCP servers MUST NOT need it.

#### Scenario: PiG session loads the Go bridge
- **WHEN** `pi-acp --runtime pig` receives `session/new` with a stdio MCP server `docs`
- **THEN** `pig` is started with `-e <dir of pi-acp>/pi-acp-pig-bridge`, no `.ts` extension path, `PI_ACP_MCP_SERVERS_FILE` naming a mode-0600 file that holds `docs`, and no `PI_ACP_MCP_SERVERS`

#### Scenario: Bridge override
- **WHEN** `PI_ACP_PIG_BRIDGE` names an executable and a PiG session declares an MCP server
- **THEN** `pig` is started with `-e` naming that executable

#### Scenario: Bridge missing
- **WHEN** no bridge executable exists and a PiG `session/new` declares an MCP server
- **THEN** the adapter answers `-32005` naming the bridge path and `PI_ACP_PIG_BRIDGE`, and spawns no process

#### Scenario: PiG resume with a missing bridge
- **WHEN** no bridge executable exists and a PiG `session/resume` declares an MCP server
- **THEN** the adapter answers `-32005` naming the bridge path and `PI_ACP_PIG_BRIDGE`, and spawns no process

#### Scenario: PiG session without MCP servers
- **WHEN** no bridge executable exists and a PiG `session/new` declares no MCP servers
- **THEN** the session opens, and `pig` gets no `-e` bridge argument and no `PI_ACP_MCP_SERVERS_FILE`

#### Scenario: Real PiG calls an MCP tool without Node
- **WHEN** the real-PiG test, ignored by default and run only with `PI_ACP_REAL_PIG=1`, opens a PiG session with a stub stdio MCP server, with no `node` on the adapter's `PATH`, and asks the model to call its tool
- **THEN** the stub receives the `tools/call`, and the turn shows a `tool_call` for `mcp__<server>__<tool>`

### Requirement: PiG MCP server file
Under the `pig` runtime, the adapter SHALL pass the MCP server list in a file readable only by the user, named by `PI_ACP_MCP_SERVERS_FILE`, and MUST NOT set `PI_ACP_MCP_SERVERS`. The bridge MUST delete the file once read; the adapter MUST delete it if the spawn fails or the session closes first. The bridge SHALL register each entry as the TypeScript bridge does, reporting a malformed entry or rejected registration on stderr without stopping the session.

#### Scenario: Server file removed after loading
- **WHEN** the Go bridge reads the server file
- **THEN** it registers every valid entry, the file no longer exists, and a malformed entry is reported on stderr while the others are registered

#### Scenario: Server file removed when the bridge never reads it
- **WHEN** a PiG session with MCP servers fails to start because `pig` exits before loading the bridge
- **THEN** the server file and its directory no longer exist after the adapter answers

#### Scenario: Server file cannot be written
- **WHEN** the adapter cannot write the server file for a PiG session with MCP servers
- **THEN** the request fails with `-32005` naming the path, and no process is spawned

## MODIFIED Requirements

### Requirement: Adapter binary and stdio transport
The system SHALL ship a `pi-acp` executable that speaks ACP protocol version 1 as JSON-RPC 2.0 over stdio, one JSON object per LF-terminated line. It MUST tolerate CRLF input, MUST write only protocol frames to stdout, MUST answer `--version` and `--help` without starting the transport, MUST accept `--runtime <pi|pig>` as defined by Runtime selection, and MUST exit cleanly when stdin reaches EOF.

#### Scenario: Version flag
- **WHEN** `pi-acp --version` is run
- **THEN** it prints `pi-acp <version>` to stdout and exits with code 0 without reading stdin

#### Scenario: Malformed frame
- **WHEN** the client sends a line that is not valid JSON
- **THEN** the adapter answers with a JSON-RPC error with code `-32700` and `id: null` and keeps reading

#### Scenario: Clean exit on EOF
- **WHEN** stdin closes with no session open
- **THEN** the adapter exits with code 0

### Requirement: Initialize and pi discovery
On `initialize`, the adapter SHALL locate the runtime executable and SHALL check that the version it prints is at least 1.0.4. For `pi`, the order is `PI_ACP_PI_BIN`, then `PATH`, then well-known install directories, then `PI_ACP_PI_CANDIDATES`. For `pig`, the order is `PI_ACP_PIG_BIN`, then `PATH`, then `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`, then `PI_ACP_PIG_CANDIDATES`; `pig --version` prints the Pi version PiG tracks, which is the version checked, and `PI_ACP_PI_BIN` is not consulted. Error messages MUST name the selected runtime, its override variable and its install hint. On success, it MUST answer protocol version 1 with `loadSession: false`, `sessionCapabilities.resume` and `sessionCapabilities.close` advertised, and `mcpCapabilities.http: true`. The result MUST also carry the top-level `_meta.steering = {"supported": true}`, next to `agentCapabilities`, advertising `_session/steering`.

#### Scenario: Supported pi
- **WHEN** the client sends `initialize` with `protocolVersion: 1` and pi 1.8.0 is found
- **THEN** the response carries `protocolVersion: 1`, `agentCapabilities.sessionCapabilities.resume`, `agentCapabilities.sessionCapabilities.close`, `agentCapabilities.mcpCapabilities.http: true` and `agentInfo.name: "pi-acp"`

#### Scenario: Supported PiG
- **WHEN** `pi-acp --runtime pig` receives `initialize` and the `pig` found through `PI_ACP_PIG_BIN` prints `1.9.0`
- **THEN** the response carries the same capabilities and `agentInfo.name: "pi-acp"` as for pi

#### Scenario: Steering advertised
- **WHEN** `initialize` succeeds
- **THEN** the result carries `_meta.steering.supported: true` at its top level

#### Scenario: pi missing
- **WHEN** no pi executable can be found
- **THEN** `initialize` fails with error code `-32001` and a message naming `PI_ACP_PI_BIN` and the install command

#### Scenario: PiG missing
- **WHEN** `pi-acp --runtime pig` receives `initialize`, no `pig` can be found, and `PI_ACP_PI_BIN` names a valid pi
- **THEN** `initialize` fails with error code `-32001` and a message naming `pig`, `PI_ACP_PIG_BIN` and the PiG install hint

#### Scenario: PiG too old
- **WHEN** `pi-acp --runtime pig` receives `initialize` and the located `pig` prints `1.0.3` for `--version`
- **THEN** `initialize` fails with error code `-32004` and a message naming `pig`, the required 1.0.4 and the version found

#### Scenario: pi too old
- **WHEN** the located pi reports version 1.0.3
- **THEN** `initialize` fails with error code `-32004` and a message stating that pi 1.0.4 or newer is required and the version found

#### Scenario: pi version unreadable
- **WHEN** the located pi prints a version that is not `major.minor.patch`
- **THEN** `initialize` fails with error code `-32004` and a message that includes the raw output

### Requirement: One pi process per session
Each `session/new` SHALL spawn one dedicated runtime process (`pi --mode rpc`, or `pig --mode rpc` under the `pig` runtime) in the session's absolute `cwd`, with `--session-id` set to the ACP session id. It MUST answer with that session id and the session's config options. A relative `cwd` MUST be rejected with `-32602`.

#### Scenario: New session spawns pi
- **WHEN** the client sends `session/new` with an absolute `cwd`
- **THEN** exactly one pi process starts in that directory with `--mode rpc` and `--session-id <sessionId>`, and the response returns `sessionId` and `configOptions`

#### Scenario: Concurrent sessions are isolated
- **WHEN** the client opens two sessions
- **THEN** two separate pi processes run, and the updates of each session carry only that session's `sessionId`

#### Scenario: Relative cwd
- **WHEN** `session/new` carries `cwd: "relative/dir"`
- **THEN** the adapter answers `-32602` and spawns no process

### Requirement: MCP servers from the client
MCP servers given in `session/new` or `session/resume` SHALL be registered in the session's runtime with no manual installation step, through the TypeScript bridge under `pi` and through the Go bridge under `pig` (Go MCP bridge for PiG):
- stdio servers keep their command, arguments and environment;
- HTTP servers keep their URL and headers;
- their tools are declared to the model directly.

The runtime MUST NOT receive an MCP server list from the adapter's own environment. SSE servers MUST be rejected with `-32602`. When delivery fails, the request MUST fail with `-32005`.

#### Scenario: Stdio MCP server is callable
- **WHEN** `session/new` declares a stdio MCP server `docs`
- **THEN** the session's pi registers `docs` with the given command, arguments and environment, and declares its tools to the model directly

#### Scenario: HTTP MCP server is callable
- **WHEN** `session/new` declares an HTTP MCP server `livespec` with an `Authorization` header
- **THEN** the session's pi registers `livespec` with that URL and that header, and declares its tools to the model directly

#### Scenario: End-to-end MCP call with real pi
- **WHEN** the real-pi test, which is ignored by default and runs only with `PI_ACP_REAL_PI=1`, opens a session with a stub stdio MCP server and asks the model to call its tool
- **THEN** the stub receives the `tools/call`, and the turn shows a `tool_call` for `mcp__<server>__<tool>`

#### Scenario: No servers declared
- **WHEN** `session/new` declares no MCP servers and the adapter's own environment carries an MCP server list (`PI_ACP_MCP_SERVERS` or `PI_ACP_MCP_SERVERS_FILE`)
- **THEN** the session's runtime receives no MCP server list and loads no MCP bridge

#### Scenario: SSE server rejected
- **WHEN** `session/new` declares an SSE MCP server
- **THEN** the adapter answers `-32602` naming the server and spawns no process

#### Scenario: Servers cannot be delivered
- **WHEN** the adapter cannot write the MCP bridge to its cache directory
- **THEN** `session/new` fails with `-32005` naming the path, and no session is opened

### Requirement: Release binaries
The project SHALL publish `pi-acp` release archives, each with a SHA-256 checksum, for `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-unknown-linux-musl` and `aarch64-unknown-linux-musl`. Each archive MUST also hold `pi-acp-pig-bridge` built for the same target next to `pi-acp`. The Linux binaries MUST be statically linked and MUST run on a system with no libc.

#### Scenario: Tagged release
- **WHEN** a tag `pi-acp-v<version>` is pushed
- **THEN** the GitHub release for that tag carries four `.tar.gz` archives and their `.sha256` files, each archive holds `pi-acp` and `pi-acp-pig-bridge`, each Linux `pi-acp` answers `--version` on an image with no libc, and each Linux bridge is a statically linked executable

### Requirement: Hermetic tests
The adapter's test suite SHALL run without network access, without a real pi or PiG and without a Go toolchain. It drives the real `pi-acp` binary over stdio against a fake runtime executable that replays JSONL fixtures and records the arguments, environment and stdin it received. The Go bridge's own tests SHALL run with `go test` and no PiG.

#### Scenario: Test suite without pi
- **WHEN** `cargo test --workspace` runs on a machine with no pi or PiG installed and no network
- **THEN** all tests pass

#### Scenario: Bridge tests without PiG
- **WHEN** `go test ./...` runs in `crates/pi-acp/pig-bridge` on a machine with no PiG
- **THEN** all tests pass
