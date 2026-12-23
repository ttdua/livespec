# pi-acp Specification

## Purpose

Defines `pi-acp`, the Rust ACP v1 adapter that lets the livespec worker pool drive pi: one `pi --mode rpc` process per session, per-session tools, skills and MCP servers, model and thinking-level options, usage reporting, headless handling of extension UI, crash recovery, and release binaries.

## Requirements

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

### Requirement: Session resume
`session/resume` SHALL restart pi for an existing session id in the given `cwd`, so pi continues the persisted conversation, and SHALL apply the request's `mcpServers` and `_meta`. It MUST work after the adapter itself was restarted. A session with no persisted conversation MUST be answered with `-32002`, and no process may be left running.

#### Scenario: Resume after adapter restart
- **WHEN** a session was prompted, the adapter process exited, and a new adapter receives `session/resume` with the same `sessionId` and `cwd`
- **THEN** pi is spawned with `--session-id <sessionId>` in that `cwd`, and the response returns the session's `configOptions`

#### Scenario: Unknown session
- **WHEN** `session/resume` names a session id with no persisted conversation
- **THEN** the adapter answers `-32002` and the spawned pi process is terminated

### Requirement: Session close
`session/close` SHALL terminate the session's pi process, reap it, and forget the session. Later requests for that session MUST fail with `-32002`.

#### Scenario: Close terminates pi
- **WHEN** the client sends `session/close` for an open session
- **THEN** the session's pi process exits, the response is empty, and a later `session/prompt` for that id fails with `-32002`

#### Scenario: Close during a turn
- **WHEN** the client sends `session/close` while a turn of that session is streaming
- **THEN** the turn's prompt response arrives with `stopReason: end_turn` and no crash notice, and no further frame for that session follows

### Requirement: Crash recovery
When the pi process of a session exits unexpectedly, the session SHALL survive. A turn in flight MUST end with `stopReason: end_turn` after an `agent_message_chunk` explaining the crash. The next `session/prompt` MUST respawn pi with the same session id, the same spawn flags and the same MCP servers, so that the conversation continues.

#### Scenario: Crash mid-turn then continue
- **WHEN** pi exits while a turn is streaming and the client then sends another `session/prompt`
- **THEN** the first turn ends with `end_turn` after a crash notice, and the second prompt runs on a new pi process spawned with the same `--session-id` and the same tool, skill and extension flags

#### Scenario: Context could not be restored
- **WHEN** the respawned pi reports an empty conversation for a session that had messages
- **THEN** the turn proceeds, and an `agent_message_chunk` first states that earlier context was lost

### Requirement: Turn streaming
For `session/prompt`, the adapter SHALL forward the text blocks to pi (other block types are ignored) and stream pi's events as `session/update` notifications until `agent_settled`. Then it SHALL answer the prompt with a stop reason. All updates of a turn MUST precede its response. Text deltas MUST become `agent_message_chunk`, thinking deltas `agent_thought_chunk`, and tool executions `tool_call` and `tool_call_update` with a status of `pending`, `in_progress`, `completed` or `failed`.

#### Scenario: Text and thoughts stream
- **WHEN** pi emits a thinking delta, then a text delta, then `agent_settled`
- **THEN** the client receives an `agent_thought_chunk` and an `agent_message_chunk` in that order, followed by the prompt response with `stopReason: end_turn`

#### Scenario: Tool call lifecycle
- **WHEN** pi runs a `bash` tool that succeeds
- **THEN** the client receives a `tool_call` with kind `execute`, then `tool_call_update` with status `in_progress`, then `tool_call_update` with status `completed` and the tool's text output

#### Scenario: Prompt while a turn runs
- **WHEN** the client sends `session/prompt` while a turn of the same session is still streaming
- **THEN** the adapter answers `-32003` and the running turn is unaffected

### Requirement: Session steering
The adapter SHALL serve `_session/steering {sessionId, prompt, _meta?}` with the wire shape of claude-agent-acp, codex-acp and opencode. While a turn runs it MUST send the prompt's text to pi as one `steer` and answer `{"outcome": "injected"}` once pi acknowledged it, without interrupting the turn. While idle, or once the turn has begun to finish, it MUST answer `{"outcome": "promptRequired", "reason": "noRunningTurn"}` and send pi nothing. It MUST NOT change pi's steering mode.

#### Scenario: Steer a running turn
- **WHEN** a turn is streaming and the client sends `_session/steering` with a text block `use the staging database`
- **THEN** pi receives `steer` with message `use the staging database` before the turn settles, the request is answered `{"outcome": "injected"}` before the prompt response, and the turn ends with exactly one prompt response

#### Scenario: Steer while idle
- **WHEN** no turn is running and the client sends `_session/steering`
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}`, pi receives no command, and no `session/update` is sent

#### Scenario: Idle behaviour opt-in accepted
- **WHEN** no turn is running and `_session/steering` carries `_meta.steering.idleBehavior: "promptRequired"`
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}`

#### Scenario: Opt-in during a turn
- **WHEN** a turn is streaming and `_session/steering` carries `_meta.steering.idleBehavior: "promptRequired"`, or `_meta: null`
- **THEN** pi receives `steer` and the answer is `{"outcome": "injected"}`

#### Scenario: Several text blocks
- **WHEN** a turn is streaming and `_session/steering` carries two text blocks and one image block
- **THEN** pi receives one `steer` whose message is the two texts joined as for `session/prompt`

#### Scenario: Steer after the turn's end began
- **WHEN** the turn has observed `agent_settled` and is still finishing (usage update) when `_session/steering` arrives
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}` and pi receives no `steer`

#### Scenario: pi gone during a turn
- **WHEN** a turn is streaming, pi has exited, and the client sends `_session/steering`
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}`, so the client's next `session/prompt` respawns pi as "Crash recovery" defines

#### Scenario: Prompt during a turn is still refused
- **WHEN** a turn is streaming and the client sends `session/prompt` for the same session
- **THEN** the adapter answers `-32003`, and `_session/steering` remains the way to reach the running turn

### Requirement: Injected steers are never dropped
A steer answered `injected` SHALL stay pi's to take: pi takes it at its next step, or, when the turn settled first, at the start of its next run. The adapter MUST NOT remove it from pi's queue and MUST NOT report it as a session update of its own.

#### Scenario: Late steer is kept for the next run
- **WHEN** a steer is answered `injected` and the turn settles before pi takes it, and the client then sends `session/prompt`
- **THEN** pi receives no `clear_queue`, no `session/update` is sent for the steer, and the next turn runs on the same pi process with the steer still in pi's queue

### Requirement: Session steering errors
The adapter SHALL reject a `_session/steering` request without sending pi anything:
- `-32602` for a session id this adapter never opened, or for invalid params;
- `-32002` for a session closed by `session/close`, until a `session/resume` of it succeeds;
- `-32005` when pi refuses the `steer` command.

Invalid params MUST mean: a missing or non-string `sessionId`, a `prompt` that is not a non-empty array with a text block, or an `idleBehavior` other than `"promptRequired"`.

#### Scenario: Unsupported idle behaviour
- **WHEN** `_session/steering` carries `_meta.steering.idleBehavior: "startNewTurn"`
- **THEN** the adapter answers `-32602` and pi receives nothing

#### Scenario: Empty prompt
- **WHEN** `_session/steering` carries `prompt: []` while a turn is streaming
- **THEN** the adapter answers `-32602`, pi receives no `steer`, and the turn is unaffected

#### Scenario: Unknown session
- **WHEN** `_session/steering` names a session id this adapter never opened
- **THEN** the adapter answers `-32602`

#### Scenario: Closed session
- **WHEN** a session was closed with `session/close` and the client then sends `_session/steering` for it
- **THEN** the adapter answers `-32002`, as `session/prompt` does for that id

#### Scenario: Closed id after an adapter restart
- **WHEN** a session was closed, the adapter restarted, and the client sends `_session/steering` for that id without resuming it
- **THEN** the adapter answers `-32602`

#### Scenario: Resumed session is steerable again
- **WHEN** a closed session is resumed with `session/resume`, a turn of it is streaming, and the client sends `_session/steering`
- **THEN** pi receives `steer` and the answer is `{"outcome": "injected"}`

#### Scenario: pi refuses the steer
- **WHEN** a turn is streaming and pi answers `steer` with `success: false`
- **THEN** the adapter answers `-32005` naming pi's error, the steer is not pending, and the turn is unaffected

### Requirement: Structured diffs for file edits
When a `write` or `edit` tool completes, its final `tool_call_update` SHALL carry `diff` content, with the absolute path resolved against the session `cwd`:
- `write` produces one diff with no `oldText`;
- `edit` produces one diff per edit, with its `oldText` and `newText`.

#### Scenario: Edit produces diffs
- **WHEN** pi completes an `edit` call on `src/lib.rs` with two edits in a session whose cwd is `/w`
- **THEN** the completing `tool_call_update` carries two `diff` entries for `/w/src/lib.rs`, each with the edit's `oldText` and `newText`

#### Scenario: Write produces a new-file diff
- **WHEN** pi completes a `write` call for `src/new.rs`
- **THEN** the completing `tool_call_update` carries one `diff` entry with `newText` equal to the written content and no `oldText`

### Requirement: Cancellation
`session/cancel` SHALL send `abort` to the session's pi, and the turn in flight MUST end with `stopReason: cancelled`. A cancel with no turn running MUST still send `abort`, and it produces no error, since it is a notification.

#### Scenario: Cancel a running turn
- **WHEN** the client sends `session/cancel` during a turn
- **THEN** pi receives `abort`, and the prompt response carries `stopReason: cancelled`

#### Scenario: Cancel with no turn
- **WHEN** the client sends `session/cancel` while the session is idle
- **THEN** pi receives `abort`, the adapter writes no frame to the client, and the next prompt runs normally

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

### Requirement: Per-session tools and skills
The adapter SHALL map `_meta.piAcp` of `session/new` and `session/resume` to pi flags:
- `tools` maps to `--tools`;
- `excludeTools` maps to `--exclude-tools`;
- each `skills` entry maps to one `--skill`;
- `title` maps to `--name`.

Every key is optional. pi's known interactive tools MUST always be excluded.

#### Scenario: Tool outside the allowlist is not offered
- **WHEN** `session/new` carries `_meta.piAcp.tools: ["read", "bash"]`
- **THEN** pi is spawned with `--tools read,bash`, so `edit` and `write` are not offered to the model

#### Scenario: Exclude list
- **WHEN** `session/new` carries `_meta.piAcp.excludeTools: ["write"]` and no allowlist
- **THEN** pi is spawned with `--exclude-tools` listing `write` and `ask_user_question`, and with no `--tools` flag

#### Scenario: Interactive tools always excluded
- **WHEN** `session/new` carries no `_meta`
- **THEN** pi is spawned with `--exclude-tools ask_user_question`

#### Scenario: Skills are passed
- **WHEN** `session/new` carries `_meta.piAcp.skills: ["/s/a", "/s/b"]`
- **THEN** pi is spawned with `--skill /s/a --skill /s/b`

#### Scenario: Allowlist with an MCP pattern
- **WHEN** `session/new` carries `_meta.piAcp.tools: ["read", "mcp__livespec__*"]`
- **THEN** pi is spawned with `--tools read,mcp__livespec__*`, so only the `livespec` server's MCP tools stay offered

#### Scenario: Exclusion wins over the allowlist
- **WHEN** `session/new` carries `_meta.piAcp.tools: ["read", "write"]` and `excludeTools: ["write"]`
- **THEN** pi is spawned with `--tools read,write` and an `--exclude-tools` list containing `write`, so `write` is not offered

#### Scenario: Interactive tool named in the allowlist
- **WHEN** `session/new` carries `_meta.piAcp.tools: ["read", "ask_user_question"]`
- **THEN** `ask_user_question` is still in the `--exclude-tools` list, so it is not offered

### Requirement: Session metadata validation
The adapter SHALL reject an invalid `_meta.piAcp` value with `-32602` naming the key, and MUST spawn no process. Invalid values are:
- `tools` or `excludeTools` that are not an array of non-empty strings without commas;
- a `tools` array that is empty, or that has an entry which is blank after trimming or starts with `+` or `-`;
- a `skills` entry that is not an absolute path;
- a `title` that is not a non-empty string.

#### Scenario: Empty or modifier allowlist
- **WHEN** `_meta.piAcp.tools` is `[]` or `["-bash"]`
- **THEN** the adapter answers `-32602` with a message naming `tools` and spawns no process

#### Scenario: Invalid metadata
- **WHEN** `_meta.piAcp.skills` contains a relative path
- **THEN** the adapter answers `-32602` with a message naming `skills` and spawns no process

### Requirement: Model and thinking-level options
Every `session/new` and `session/resume` response SHALL advertise:
- a `model` option (category `model`), with values `provider/id` built from pi's available models;
- a `thinkingLevel` option (category `thought_level`), with pi's available thinking levels.

`session/set_config_option` MUST apply the value to the running pi without restarting it and MUST return the refreshed options. An unknown `configId` or an unadvertised value MUST be rejected with `-32602`.

#### Scenario: Options advertised
- **WHEN** pi reports models `anthropic/sonnet` and `openai/gpt-6` and levels `off`, `low` and `high`
- **THEN** `session/new` returns a `model` option with those two values and a `thinkingLevel` option with those three values, each with its current value

#### Scenario: Switch model
- **WHEN** the client sets `model` to `openai/gpt-6`
- **THEN** pi receives `set_model` with provider `openai` and modelId `gpt-6`, and the response returns the refreshed options

#### Scenario: Unknown value
- **WHEN** the client sets `thinkingLevel` to `turbo`, which pi did not advertise
- **THEN** the adapter answers `-32602` and pi receives no command

### Requirement: Thinking-level change timing
A `thinkingLevel` change SHALL NOT alter an assistant message already being generated; it MUST apply from pi's next LLM request. A client that wants a level applied before its next Input sends the change before that `session/prompt`.

#### Scenario: Thought level change takes effect on the next step
- **WHEN** a turn is streaming and the client sets `thinkingLevel` to `high`
- **THEN** pi receives `set_thinking_level` with level `high` before the turn settles, without the message being generated being interrupted; the response returns `thinkingLevel` with current value `high`, and the next prompt of the session runs on the same pi process, whose state reports level `high`

#### Scenario: Thought level change between turns
- **WHEN** no turn is running and the client sets `thinkingLevel` to `low`, then sends a prompt
- **THEN** pi receives `set_thinking_level` with level `low` before that prompt, and the same pi process serves the prompt

### Requirement: Usage per turn
When a turn settles, the adapter SHALL report the turn's token usage (input, output, cache read, cache write, total) in the prompt response under `_meta.piAcp.usage`, summed over the assistant messages of the turn. When pi reports a context window, it SHALL also send a `usage_update` session update with the tokens used, the window size and the cumulative cost.

#### Scenario: Usage reported
- **WHEN** a turn produces two assistant messages with input 100 and 50, output 20 and 10, cache read 80 and 40, and cache write 5 and 0
- **THEN** the prompt response carries `_meta.piAcp.usage` with `inputTokens: 150`, `outputTokens: 30`, `cachedReadTokens: 120`, `cachedWriteTokens: 5` and `totalTokens: 305`

#### Scenario: Context window update
- **WHEN** `get_session_stats` reports a context usage of 60000 tokens in a window of 200000 and a cost of 0.45
- **THEN** the client receives a `usage_update` with `used: 60000`, `size: 200000` and cost amount `0.45` in `USD` before the prompt response

### Requirement: Extension UI requests are cancelled and reported
Every dialog-class `extension_ui_request` (`select`, `confirm`, `input`, `editor`) SHALL be answered at once with `cancelled: true`, in or out of a turn. Each one MUST be reported as a warning for that session:
- a `notice` update with severity `warning` when the client advertised `session.notices`;
- otherwise an `agent_message_chunk` with `_meta.piAcp.warning: "extension_ui_cancelled"`.

Fire-and-forget UI methods MUST be ignored.

#### Scenario: Dialog cancelled with notice support
- **WHEN** pi sends a `select` request with id `ui-1` and title `Which flavor?` during a turn, and the client advertised `session.notices`
- **THEN** pi receives `{"type":"extension_ui_response","id":"ui-1","cancelled":true}`, the client receives a `notice` with severity `warning` naming `select` and `Which flavor?`, and the turn continues to `end_turn`

#### Scenario: Dialog cancelled without notice support
- **WHEN** pi sends a `confirm` request and the client did not advertise `session.notices`
- **THEN** pi receives the cancellation, and the client receives an `agent_message_chunk` with `_meta.piAcp.warning: "extension_ui_cancelled"`

#### Scenario: Dialog outside a turn
- **WHEN** pi sends an `input` request while no turn is running
- **THEN** pi receives the cancellation, and the client receives the warning as a `session/update` notification for that session

#### Scenario: Fire-and-forget ignored
- **WHEN** pi sends a `setStatus` request
- **THEN** nothing is written to pi, and no update reaches the client

### Requirement: Release binaries
The project SHALL publish `pi-acp` release archives, each with a SHA-256 checksum, for `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-unknown-linux-musl` and `aarch64-unknown-linux-musl`. Each archive MUST also hold `pi-acp-pig-bridge` built for the same target next to `pi-acp`. The Linux binaries MUST be statically linked and MUST run on a system with no libc. Only a pushed `pi-acp-v*` tag SHALL start a release, and the release MUST NOT re-run lint or tests. Before any build, a preflight job MUST check that the tag matches `pi-acp-v<major>.<minor>.<patch>` with an optional `-<pre-release>` suffix, that the tagged commit is an ancestor of `origin/main`, that the tag version equals the `pi-acp` crate version, and that the latest completed `e2e-ok` check run on the tagged commit succeeded; a tag with a pre-release suffix SHALL publish a pre-release. Publishing MUST create the release as a draft with every archive attached and then publish it in the same job, and MUST fail without changes when a release for the tag already exists. Two release runs for the same tag MUST NOT run at once, and a running release MUST NOT be cancelled by a later one.

#### Scenario: Tagged release
- **WHEN** a tag `pi-acp-v<version>` is pushed
- **THEN** the GitHub release for that tag carries four `.tar.gz` archives and their `.sha256` files, each archive holds `pi-acp` and `pi-acp-pig-bridge`, each Linux `pi-acp` answers `--version` on an image with no libc, and each Linux bridge is a statically linked executable

#### Scenario: Preflight rejects an unverified commit
- **WHEN** the tagged commit is not on `origin/main`, its tag version differs from the crate version, the tag does not match the pattern, or `e2e-ok` on it is missing or not `success`
- **THEN** the preflight job fails, naming the failed check, and no build job runs

#### Scenario: Pre-release tag
- **WHEN** a tag `pi-acp-v<major>.<minor>.<patch>-rc.<n>` passes preflight
- **THEN** the release is published marked as a pre-release

#### Scenario: Existing release is not touched
- **WHEN** a release for the pushed tag already exists
- **THEN** the publish job fails and the existing release is unchanged

#### Scenario: Release workflow shape
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts that the release triggers only on `pi-acp-v*` tags, has non-cancelling concurrency keyed by the ref, that every build job needs the preflight, that the preflight script checks the tag pattern, ancestry of `origin/main`, crate version and `e2e-ok`, and that publish creates a draft before publishing it

### Requirement: Hermetic tests
The adapter's test suite SHALL run without network access, without a real pi or PiG and without a Go toolchain. It drives the real `pi-acp` binary over stdio against a fake runtime executable that replays JSONL fixtures and records the arguments, environment and stdin it received. The Go bridge's own tests SHALL run with `go test` and no PiG.

#### Scenario: Test suite without pi
- **WHEN** `cargo test --workspace` runs on a machine with no pi or PiG installed and no network
- **THEN** all tests pass

#### Scenario: Bridge tests without PiG
- **WHEN** `go test ./...` runs in `crates/pi-acp/pig-bridge` on a machine with no PiG
- **THEN** all tests pass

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

### Requirement: Start time limit
The adapter SHALL wait up to 60 seconds for the first answer of a runtime process it started, because the runtime may have to build its extension cache first. Every later command SHALL keep its limit of 10 seconds. When the first answer does not come in time, the adapter SHALL answer `-32005` with a message naming the runtime and the command, and SHALL terminate the process.

#### Scenario: Slow start
- **WHEN** the runtime needs longer than the limit of a later command, but less than the start limit, to answer its first command
- **THEN** `session/new` succeeds

#### Scenario: Slow later command
- **WHEN** the runtime has answered its first command and then does not answer a later one within that command's limit
- **THEN** the adapter answers `-32005` naming the command

#### Scenario: Start that never answers
- **WHEN** the runtime answers nothing within the start limit
- **THEN** the adapter answers `-32005` naming the first command and the process is terminated
