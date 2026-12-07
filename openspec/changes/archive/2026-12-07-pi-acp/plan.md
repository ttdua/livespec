# pi-acp Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Ship `crates/pi-acp`, a Rust ACP v1 agent adapter that runs one `pi --mode rpc` per session, with per-session tools, skills and MCP servers, config options, usage, and headless extension UI handling.

**Architecture:**
- A hand-rolled LF JSON-RPC transport (`transport.rs`, `rpc.rs`) feeds `agent.rs`, which dispatches ACP methods and owns a table of `Session`s.
- Each session holds a `SpawnSpec`, built purely from the request by `session_meta`, `mcp_bridge` and `launch`, and a `PiRuntime` child.
- Prompts run as detached `Turn` tasks that translate pi events into `SessionUpdate`s through one ordered outbound queue (design D1, D2).

**Tech Stack:**
- Rust (edition 2024) and `tokio`;
- `agent-client-protocol` 5.x (`v1::schema` types only, default features);
- `serde`, `serde_json`, `thiserror`, `uuid` (v4).

The embedded pi extension is TypeScript and uses only pi's extension API.

## Global Constraints

- pi minimum version `1.0.4`. ACP protocol version `1` only. Targets: macOS and Linux.
- No `unwrap()`/`expect()` outside tests. Every pi RPC call has a timeout (`RPC_TIMEOUT` = 10 s; `get_session_stats` 2 s; `pi --version` 5 s).
- stdout carries protocol frames only; diagnostics go to stderr.
- Tests are hermetic. The black-box tests spawn the adapter with `env_clear()` and `PATH=/nonexistent`, and point `PI_ACP_PI_BIN` at `fake-pi`.
- Code, comments, docs and commits are in English. Commit after each task. Run `cargo fmt` and `cargo clippy --all-targets -- -D warnings` clean before each commit.
- Follow `coding-standards` and `rust-best-practices`: one responsibility per module; pure functions for mapping and validation.

## Review Focus

1. **A session whose `_meta.piAcp` carries an unknown key or a non-object `piAcp`.** Unknown keys are ignored; a non-object `piAcp` is `-32602`. Tested in Task 3 (`unknown_meta_keys_are_ignored`, `non_object_pi_acp_is_rejected`).
2. **An MCP server name that pi rejects** (for example one containing `.`). The extension logs the error to stderr and registers the other servers. Tested in Task 3 through the extension's source-level contract (`bridge_registers_each_server_independently`), which asserts a `try`/`catch` per server.
3. **Two dialogs arriving back to back, one of them without an `id`.** Each dialog with an id gets its own reply; the one without an id gets no reply and still produces a warning. Tested in Task 5 (`dialog_without_id_warns_without_reply`).
4. **`session/close` while a turn is streaming.** This is now a spec scenario ("Close during a turn"), tested in Task 6 (`close_during_turn_settles_prompt`).
5. **A model switch that changes the available thinking levels.** The returned `thinkingLevel` options reflect the new levels. Tested in Task 4 (`model_switch_refreshes_thinking_levels`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `pi-acp` CLI | new | `pi-acp` (speaks ACP on stdio); `pi-acp --version` → `pi-acp <CARGO_PKG_VERSION>\n`, exit 0; `pi-acp --help` → usage, exit 0; any other argument → usage on stderr, exit 2 | yes |
| `initialize` result | new | `{protocolVersion: 1, agentCapabilities: {loadSession: false, promptCapabilities: {}, mcpCapabilities: {http: true, sse: false}, sessionCapabilities: {resume: {}, close: {}}}, agentInfo: {name: "pi-acp", version}, authMethods: []}` | yes |
| `_meta.piAcp` (request) | new | on `session/new` and `session/resume`: `{tools?: string[] /* non-empty; no blank, +x or -x entries (user decision at apply, final review I1/Q1/Q2) */, excludeTools?: string[], skills?: string[] /* absolute */, title?: string}`; unknown keys ignored | yes |
| `_meta.piAcp.usage` (prompt response) | new | `{inputTokens: u64, outputTokens: u64, cachedReadTokens: u64, cachedWriteTokens: u64, totalTokens: u64}`; `totalTokens` = sum of the four | yes |
| `_meta.piAcp.warning` (message chunk) | new | on an `agent_message_chunk`: `{"piAcp": {"warning": "extension_ui_cancelled", "method": "select"\|"confirm"\|"input"\|"editor"}}` | yes |
| Notice update | new | `SessionUpdate::Notice {severity: "warning", title: "Extension dialog cancelled", description: "<method>: <title>"}`, only when `clientCapabilities.session.notices` is present | yes |
| Config options | new | `configId: "model"`, category `model`, values `"<provider>/<id>"`, name `name \|\| id`; `configId: "thinkingLevel"`, category `thought_level`, values = pi levels verbatim | yes |
| Error codes | new | `-32001` pi not found · `-32002` session not found · `-32003` turn in flight · `-32004` unsupported pi version · `-32005` pi runtime failure · standard `-32700`, `-32600`, `-32601`, `-32602` | yes |
| `PI_ACP_PI_BIN` | new | env var: absolute path of the pi executable; highest discovery priority | yes |
| `PI_ACP_PI_CANDIDATES` | new | env var: extra `:`-separated directories, probed after the well-known ones | yes |
| `PI_ACP_MCP_SERVERS` | new | env var set on pi by the adapter: JSON `[{name: string, config: {command, args, env: {K: V}, exposure: "direct"} \| {url, headers: {K: V}, exposure: "direct"}}]`; absent when there are no servers | no (adapter ↔ embedded extension) |
| Embedded extension | new | `crates/pi-acp/extension/pi-acp-bridge.ts`; written to `${XDG_CACHE_HOME:-~/.cache}/pi-acp/<version>/pi-acp-bridge.ts`; loaded with `-e <path>` | no |
| pi argv | new | `--mode rpc --session-id <id> [--name <title>] [--tools a,b] --exclude-tools <excludeTools…,ask_user_question> [--skill <p>]… [-e <bridge>]` | no |
| `SpawnSpec` | new | `struct SpawnSpec { program: PathBuf, cwd: PathBuf, session_id: String, meta: SessionMeta, mcp: Vec<BridgeEntry>, bridge_path: Option<PathBuf> }` with `fn argv(&self) -> Vec<OsString>` and `fn env_overrides(&self) -> EnvOverrides` | no |
| `EnvOverrides` | new | `struct EnvOverrides { set: Vec<(String, String)>, remove: Vec<String> }` | no |
| `mcp_bridge` functions | new | `fn serialize_env(&[BridgeEntry]) -> Option<String>` (`None` for an empty slice); `fn cache_root(get_env: impl Fn(&str) -> Option<String>) -> Option<PathBuf>` (deviation, Task 4: `None` when neither `XDG_CACHE_HOME` nor `HOME` is set, so no relative path reaches `-e`; `session/new` with MCP servers then fails with `-32005`); `fn materialize_extension(cache_root: &Path) -> io::Result<PathBuf>` | no |
| Error mapping | new | `impl From<DiscoveryError> for AcpError` (`NotFound`, `OverrideInvalid` → `-32001`; `TooOld`, `Unparseable` → `-32004`); `From<MetaError>` → `-32602` ("invalid _meta.piAcp.<key>: <reason>"); `From<BridgeError>` → `-32602` ("unsupported MCP transport for server <name>"); `From<RuntimeError>` → `-32005`; an unknown session id → `-32002` with `data: {sessionId}`; turn in flight → `-32003` | no |
| `SessionMeta` | new | `struct SessionMeta { tools: Option<Vec<String>>, exclude_tools: Vec<String>, skills: Vec<PathBuf>, title: Option<String> }`; `fn parse(meta: Option<&serde_json::Map<String, Value>>) -> Result<SessionMeta, MetaError>`; `MetaError { key: &'static str, reason: String }` | no |
| `BridgeEntry` | new | `#[derive(Serialize)] struct BridgeEntry { name: String, config: BridgeConfig }`; `enum BridgeConfig { Stdio { command: String, args: Vec<String>, env: BTreeMap<String,String>, exposure: &'static str }, Http { url: String, headers: BTreeMap<String,String>, exposure: &'static str } }` (serde untagged); `fn to_bridge_entries(&[McpServer]) -> Result<Vec<BridgeEntry>, BridgeError>`; `BridgeError::UnsupportedTransport { name: String }` → `-32602` | no |
| `TurnUsage` | new | `#[derive(Default)] struct TurnUsage { input: u64, output: u64, cache_read: u64, cache_write: u64 }`; `fn add_message_end(&mut self, event: &Value)`; `fn to_meta(&self) -> Value` | no |
| Release artifacts | new | tag `pi-acp-v<semver>`; `pi-acp-v<semver>-<target>.tar.gz` (+ `.sha256`) containing `pi-acp`, `README.md` and `LICENSE.md` (deviation, after merging main: repo-scaffold added `LICENSE.md`; owner decided to ship it in the archive) | yes |
| fake-pi env contract | new | test-only; see "Fake pi fixture format" below | no |

### Fake pi fixture format

The `fake-pi` binary is test-only. It is configured by env vars, and each path may contain `{pid}`.

**Env vars**

- `FAKE_PI_VERSION`: default `1.8.0`. `fake-pi --version` prints `pi <value>` and exits 0.
- `FAKE_PI_ARGS_LOG`: one JSON array line with the argv.
- `FAKE_PI_ENV_LOG`: one JSON object line with the environment.
- `FAKE_PI_CWD_LOG`: one line with the cwd.
- `FAKE_PI_STDIN_LOG`: every stdin line, appended verbatim.
- `FAKE_PI_FIXTURE`: the JSONL fixture (format below).
- `FAKE_PI_EVENT_TRIGGER`: a command type, default `prompt`. Each stdin command of that type replays the next turn block, in order.
- `FAKE_PI_EXIT_GATE`: a file path. At an `{"__exit_gate__":true}` marker, if the file exists, the stub deletes it and exits with `FAKE_PI_EXIT_CODE` (default 1). Otherwise the marker is skipped, so the next stub instance continues normally.
- `FAKE_PI_EXIT_CODE`: the exit code used at the gate and on stdin EOF (default 0 on EOF).

**Fixture lines**, in file order:

- `{"on":"<command>","data":{...}}` or `{"on":"<command>","error":"..."}`: a scripted response. Lines for the same command form an ordered queue, and the Nth call gets the Nth entry. The last entry repeats once the queue is used up, so a single line acts as a constant response. The response echoes the request `id`. Scripted responses are pure; no command changes the state, and a test that needs a changed value scripts a second `on` line.
- `{"__on_start__":[<event>...]}`: events written right after the first stdin command has been answered. This is used for a dialog that arrives outside a turn.
- `{"__turn__":[<event or marker>...]}`: one turn block, replayed when the trigger command arrives. The blocks are consumed in order.
- Markers inside a turn block:
  - `{"__exit_gate__":true}`: see `FAKE_PI_EXIT_GATE`.
  - `{"__wait_for__":"<command type>"}`: pause the replay until that stdin command arrives. Commands read meanwhile are logged and answered from the scripted queue.

A resume fixture scripts `get_state` with `messageCount: 3` for an existing session, or `0` for an unknown one.

---

## Task 1: Workspace, transport and fake pi — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `Cargo.toml`, `crates/pi-acp/Cargo.toml`, `crates/pi-acp/src/main.rs`, `crates/pi-acp/src/rpc.rs`, `crates/pi-acp/src/transport.rs`, `crates/pi-acp/src/agent.rs` (stub dispatch: every method `-32601`), `crates/pi-acp/src/bin/fake_pi.rs`, `crates/pi-acp/tests/common/mod.rs`, `crates/pi-acp/tests/stdio_transport.rs`
- Modify: `.gitignore` (create it if it is missing; add `/target`)

**Interfaces:**
- Produces:
  - `rpc::{classify, Incoming, ok_response, error_response, notification, parse_error_response, codes}` (buzz-pi-acp `rpc.rs` semantics);
  - `transport::run(input, output, &mut Adapter)`;
  - `Adapter::{new, take_outbound, outbound, close_outbound, handle_request, handle_notification, start_prompt}`;
  - `type Outbound = mpsc::UnboundedSender<Value>`;
  - `tests/common::{AdapterProcess::spawn(&[(&str,&str)]), send, next_frame, request(id, method, params) -> Value, fixture_path(name), wait_exit}`.

- [ ] **Step 1:** Write the workspace and crate manifests.
  - The workspace has `members = ["crates/pi-acp"]`, plus `[profile.release] lto = "thin"`, `strip = true`.
  - The crate has bins `pi-acp` (`src/main.rs`) and `fake-pi` (`src/bin/fake_pi.rs`).
  - Dependencies: `agent-client-protocol = "5"`, `tokio` (rt-multi-thread, macros, io-std, io-util, process, sync, time), `serde`, `serde_json`, `thiserror`, `uuid` (`v4`).
  - Run `cargo build`; expect success.
  - Add `src/acp_surface.rs` with a `#[cfg(test)]` test `acp_schema_exposes_required_types`. It constructs `SessionUpdate::Notice(Notice::new(NoticeSeverity::Warning, "t"))`, `SessionUpdate::UsageUpdate(UsageUpdate::new(1, 2).cost(Cost::new(0.1, "USD")))`, `SessionCapabilities::new()` with `resume` and `close` set, and `McpCapabilities` with `http: true`, all from `agent_client_protocol::v1::schema`. Run it; expect PASS. It guards the crate version against missing stable types.
- [ ] **Step 2:** Write the failing tests in `tests/stdio_transport.rs`:
  - `version_flag_prints_version_without_stdin`: the output equals `format!("pi-acp {}\n", env!("CARGO_PKG_VERSION"))` and the exit code is 0;
  - `malformed_frame_gets_parse_error_and_loop_continues`: send `not json`, then a valid request; the first frame has `error.code == -32700` and `id == null`, and the second frame answers id 2;
  - `stdin_eof_exits_zero`.

  Run `cargo test -p pi-acp --test stdio_transport`; expect FAIL.
- [ ] **Step 3:** Port `rpc.rs` and `transport.rs` from buzz-pi-acp, unchanged in behaviour: 16 MiB frame cap, CRLF stripped, blank lines skipped, `session/prompt` routed to `start_prompt`. Implement the `main.rs` flag handling according to the CLI contract.
- [ ] **Step 4:** Implement `fake_pi.rs` exactly as "Fake pi fixture format" describes.
  - Run a single-threaded loop: read a stdin line, log it, answer it from the scripted queue, and then run any replay it triggers.
  - Add unit tests in `fake_pi.rs`:
    - `scripted_queue_advances_then_repeats_last`;
    - `turn_blocks_replay_in_order`;
    - `wait_for_pauses_until_command`;
    - `exit_gate_consumes_file_once`.
  - Port `tests/common/mod.rs` from buzz, and add `request()`, `fixture_path()`, `read_json_lines(path)` and `pid_logs(dir) -> Vec<(pid, Value)>`.
- [ ] **Step 5:** Run `cargo test -p pi-acp`; expect PASS. Run `cargo clippy --all-targets -- -D warnings` and `cargo fmt --check`; expect them clean.
- [ ] **Step 6:** Commit: `feat(pi-acp): workspace, stdio transport and fake pi`.

---

## Task 2: Initialize and pi discovery — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Create: `crates/pi-acp/src/discovery.rs`, `crates/pi-acp/tests/initialize.rs`
- Modify: `crates/pi-acp/src/agent.rs`, `crates/pi-acp/src/main.rs`

**Interfaces:**
- Consumes: `Adapter`, `tests/common` (Task 1).
- Produces:
  - `discovery::{resolve_pi(get_env: impl Fn(&str)->Option<String>) -> Result<PathBuf, DiscoveryError>, check_version(program: &Path) -> Result<semver triple, DiscoveryError>, MIN_PI_VERSION: (u32,u32,u32) = (1,0,4)}`;
  - `DiscoveryError::{NotFound, OverrideInvalid{path}, TooOld{found}, Unparseable{output}}` mapped to `-32001` (the first two) and `-32004` (the last two);
  - `Adapter::new(pi: Result<PathBuf, DiscoveryError>)`. The version check runs inside `initialize` and is cached.

- [ ] **Step 1:** Write the failing tests in `tests/initialize.rs`:
  - `initialize_advertises_capabilities_with_supported_pi`: assert the whole `initialize` result contract with `FAKE_PI_VERSION=1.8.0`;
  - `initialize_fails_when_pi_missing`: no `PI_ACP_PI_BIN`; the code is `-32001`, and the message contains `PI_ACP_PI_BIN` and `npm install -g @earendil-works/pi-coding-agent`;
  - `initialize_fails_when_pi_too_old`: `FAKE_PI_VERSION=1.0.3`; the code is `-32004`, and the message contains `1.0.4` and `1.0.3`;
  - `initialize_fails_when_version_unparseable`: `FAKE_PI_VERSION=banana`; the code is `-32004`.

  Unit tests in `discovery.rs`: `parses_last_token_semver` (`"pi 1.8.0"` and `"1.8.0"` → (1,8,0)), `override_wins_over_path`, `candidates_env_is_probed`.

  Run them; expect FAIL.
- [ ] **Step 2:** Implement `discovery.rs`: buzz's search order and well-known directory list (Windows branches dropped), then `<pi> --version` through `tokio::process` with a 5 s timeout.
- [ ] **Step 3:** Implement `initialize` according to the contract (version negotiation as in buzz: echo 1, otherwise answer 1).
- [ ] **Step 4:** Run `cargo test -p pi-acp`; expect PASS. Commit: `feat(pi-acp): initialize with pi discovery and version floor`.

---

## Task 3: Session launch: metadata, flags and MCP bridge — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `crates/pi-acp/src/session_meta.rs`, `crates/pi-acp/src/mcp_bridge.rs`, `crates/pi-acp/src/launch.rs`, `crates/pi-acp/extension/pi-acp-bridge.ts`
- Modify: `crates/pi-acp/src/main.rs` (module declarations only; when Tasks 2 and 3 run in parallel, the later merge keeps both sets of `mod` lines)

**Interfaces:**
- Produces: `SessionMeta`, `MetaError`, `BridgeEntry`, `to_bridge_entries`, `SpawnSpec`, `EnvOverrides { set: Vec<(String,String)>, remove: Vec<String> }`, `INTERACTIVE_TOOLS: &[&str] = &["ask_user_question"]`, `MCP_SERVERS_ENV = "PI_ACP_MCP_SERVERS"`, `mcp_bridge::materialize_extension(cache_root: &Path) -> io::Result<PathBuf>`, `mcp_bridge::cache_root(get_env) -> PathBuf`. Shapes are in Contracts.

- [ ] **Step 1:** Write the failing unit tests.
  - `session_meta`:
    - `absent_meta_yields_defaults`;
    - `parses_all_keys`;
    - `relative_skill_is_rejected_naming_skills` (`err.key == "skills"`);
    - `tool_entry_with_comma_is_rejected` (key `tools`);
    - `empty_title_is_rejected`;
    - `unknown_meta_keys_are_ignored`;
    - `non_object_pi_acp_is_rejected` (key `piAcp`).
  - `mcp_bridge`:
    - `stdio_server_maps_command_args_env_object_direct`: the ACP `env [{name:"K",value:"V"}]` becomes `{"K":"V"}` and `exposure == "direct"`;
    - `http_server_maps_url_and_headers_direct`;
    - `sse_server_is_rejected_naming_it`: `to_bridge_entries` returns `Err(BridgeError::UnsupportedTransport { name })`;
    - `no_servers_serialize_to_none`;
    - `materialize_writes_once_and_is_idempotent`: write into a temp directory, then write again; the content is unchanged and the mode is 0644;
    - `bridge_registers_each_server_independently`: the embedded source contains `registerMcpServer` inside a per-entry `try` and reads `PI_ACP_MCP_SERVERS`.
  - `launch`:
    - `default_argv_has_rpc_session_id_and_interactive_exclusion` (`--mode rpc --session-id S --exclude-tools ask_user_question`, no `--tools`);
    - `allowlist_maps_to_tools_flag` (`--tools read,bash`);
    - `exclude_list_merges_with_interactive` (`--exclude-tools write,ask_user_question`);
    - `allowlist_keeps_mcp_pattern_verbatim` (`--tools read,mcp__livespec__*`);
    - `skills_repeat_flag`;
    - `title_maps_to_name`;
    - `bridge_adds_extension_flag_and_env`;
    - `no_mcp_removes_env`: `env_overrides().remove` contains `PI_ACP_MCP_SERVERS`, and argv has no `-e`.

  Run them; expect FAIL.
- [ ] **Step 2:** Implement `session_meta.rs` (validation according to design D4).
- [ ] **Step 3:** Implement `mcp_bridge.rs`.
  - `cache_root` = `$XDG_CACHE_HOME` or `$HOME/.cache`, joined with `pi-acp/<CARGO_PKG_VERSION>`.
  - Write to a temp file, then rename.
- [ ] **Step 4:** Write `extension/pi-acp-bridge.ts`:
  - a default export `(pi) => { … }`;
  - parse `process.env.PI_ACP_MCP_SERVERS` (it may be absent);
  - for each `{name, config}`, call `pi.registerMcpServer(name, config)` inside `try`, with `console.error` on failure;
  - no imports.

  Embed it with `include_str!("../extension/pi-acp-bridge.ts")`.
- [ ] **Step 5:** Implement `launch.rs` (the argv order is the one in Contracts).
- [ ] **Step 6:** Run `cargo test -p pi-acp --bin pi-acp` (the crate has no library target, so unit tests live in the `pi-acp` bin); expect PASS. Commit: `feat(pi-acp): session metadata, MCP bridge and pi launch flags`.

---

## Task 4: pi runtime, session lifecycle and config options — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `crates/pi-acp/src/runtime.rs`, `crates/pi-acp/src/config_options.rs`, `crates/pi-acp/src/session.rs`, `crates/pi-acp/tests/session_lifecycle.rs`, `crates/pi-acp/tests/session_launch.rs`, `crates/pi-acp/tests/config_options.rs`, fixtures `crates/pi-acp/tests/fixtures/{session-basic,session-resume-existing,session-resume-empty,model-switch}.jsonl`
- Modify: `crates/pi-acp/src/agent.rs`

**Interfaces:**
- Consumes: `SpawnSpec`, `SessionMeta::parse`, `to_bridge_entries`, `materialize_extension` (Task 3); discovery (Task 2).
- Produces:
  - `PiRuntime::{spawn(&SpawnSpec) -> Result<(PiRuntime, mpsc::UnboundedReceiver<Value>), RuntimeError>, call(&self, cmd, fields) -> Result<Value, RuntimeError>, notify, is_exited, reap}`;
  - the read loop forwards `extension_ui_request` frames to the events channel (Task 5 handles them);
  - `config_options::{refresh(&PiRuntime) -> Result<(Vec<SessionConfigOption>, PiState), RuntimeError>, apply(&PiRuntime, &[SessionConfigOption], config_id, value) -> Result<(), AcpError>}`;
  - `Session { spec: SpawnSpec, runtime: PiRuntime, events: Arc<Mutex<EventTap>>, turn: Arc<TurnState>, config_options, client_notices: bool }`;
  - `Session::open(spec) -> Result<Session, AcpError>`.

- [ ] **Step 1:** Write the failing black-box tests (fake-pi argv, env and cwd logs with `{pid}`).
  - `tests/session_launch.rs`:
    - `new_session_spawns_pi_with_rpc_and_session_id`: the argv contains `--mode rpc` and `--session-id <response.sessionId>`, and the cwd log equals the request cwd;
    - `concurrent_sessions_spawn_separate_processes`: two distinct pids and two session ids; after one prompt on each session, every `session/update` carries the `sessionId` of the session that was prompted;
    - `relative_cwd_is_rejected_without_spawn`: `-32602`, and no args log is created;
    - `allowlist_limits_offered_tools`;
    - `exclude_list_is_passed`;
    - `interactive_tools_always_excluded`;
    - `skills_are_passed`;
    - `allowlist_with_mcp_pattern_is_verbatim`;
    - `invalid_meta_is_rejected_without_spawn` (`-32602`, the message contains `skills`);
    - `exclusion_wins_over_allowlist` (argv has `--tools read,write` and `--exclude-tools write,ask_user_question`);
    - `interactive_tool_in_allowlist_stays_excluded`;
    - `sse_server_is_rejected_without_spawn` (`-32602` naming the server, no args log);
    - `unwritable_bridge_cache_fails_session` (the session declares one stdio MCP server; `XDG_CACHE_HOME` points at a temp dir with mode 0555; `-32005` whose message contains that path; no args log; the test returns early when the effective uid is 0);
    - `stdio_mcp_server_reaches_bridge_env`: the env log's `PI_ACP_MCP_SERVERS` parses to the stdio entry, and the argv has `-e` with a path ending in `pi-acp-bridge.ts`;
    - `http_mcp_server_reaches_bridge_env`: the entry has `url`, `headers.Authorization` and `exposure: "direct"`;
    - `no_servers_strip_inherited_mcp_env`: the adapter is spawned with `PI_ACP_MCP_SERVERS=leak`; the pi env log has no such key, and the argv has no `-e`.
  - `tests/session_lifecycle.rs`:
    - `resume_after_adapter_restart_spawns_same_session_id`: adapter A creates session S and exits; adapter B gets `session/resume {S, cwd}` with fixture `get_state.messageCount = 3`; the argv has `--session-id S`, and the response has `configOptions`;
    - `resume_unknown_session_is_not_found`: `messageCount = 0` → `-32002`, and the fake pi process has exited (`wait_exit` on its pid);
    - `close_terminates_pi_and_forgets_session`: after close, the pid is gone, and `session/prompt` gives `-32002`.
  - `tests/config_options.rs`:
    - `options_advertised_with_current_values`;
    - `model_switch_sends_set_model_and_returns_options` (the stdin log has `{"type":"set_model","provider":"openai","modelId":"gpt-6"}`);
    - `model_switch_refreshes_thinking_levels` (the fixture returns different levels on the second `get_available_thinking_levels`);
    - `unknown_thinking_value_is_rejected_without_pi_command`;
    - `unknown_config_id_is_rejected`.

  Run them; expect FAIL.
- [ ] **Step 2:** Implement `runtime.rs` from buzz's `runtime.rs`, with these changes:
  - spawn from `SpawnSpec` (argv plus `EnvOverrides`, `kill_on_drop`);
  - `RuntimeError` maps to `-32005`;
  - extension UI frames are forwarded instead of answered here.
  - `call` is id-correlated and independent of any turn: several calls may be outstanding at once, and writes to stdin are serialized on an async mutex with a 10 s timeout.
  - `reap()`: close stdin, wait up to 2 s, then `kill()`, then `wait()`; it is idempotent.
- [ ] **Step 3:** Implement `config_options.rs`.
  - The builder and the `provider/id` split are ported from buzz, without the `none → off` alias.
  - `apply` validates the value against the advertised option values before sending.
- [ ] **Step 4:** Implement `session.rs` and the agent's `session/new`, `session/resume` and `session/close`:
  - `session/new` and `session/resume` run in this order, and any failure stops before a process exists:
    1. parse the request; check that `cwd` is absolute (`-32602`);
    2. `SessionMeta::parse` (`MetaError` → `-32602`);
    3. `to_bridge_entries` (`BridgeError` → `-32602`);
    4. only when the entries are non-empty, `materialize_extension(cache_root(env))`, where an `io::Error` becomes `-32005` with the message `cannot write MCP bridge to <path>: <error>`;
    5. build the `SpawnSpec`; spawn; `config_options::refresh`.
  - add the `From<…> for AcpError` impls from the Error mapping contract in `agent.rs`;
  - generate the id with `Uuid::new_v4()`;
  - resume checks `get_state.messageCount > 0`, otherwise it reaps and answers `-32002`;
  - unknown session ids are `-32002` everywhere;
  - record `client_notices` from `initialize`'s `clientCapabilities.session.notices`.
- [ ] **Step 5:** Run `cargo test -p pi-acp`; expect PASS. Commit: `feat(pi-acp): pi runtime, session lifecycle and config options`.

---

## Task 5: Turns: streaming, diffs, cancel, extension UI and usage — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `crates/pi-acp/src/translator.rs`, `crates/pi-acp/src/extension_ui.rs`, `crates/pi-acp/src/usage.rs`, `crates/pi-acp/src/turn.rs`, `crates/pi-acp/tests/turn_streaming.rs`, `crates/pi-acp/tests/extension_ui.rs`, `crates/pi-acp/tests/usage.rs`, fixtures `crates/pi-acp/tests/fixtures/{turn-text-thinking,turn-bash-tool,turn-write-edit-tools,turn-cancel,turn-extension-ui,turn-usage,turn-thinking-change}.jsonl`
- Modify: `crates/pi-acp/src/agent.rs`, `crates/pi-acp/src/session.rs`

**Interfaces:**
- Consumes: `Session`, `PiRuntime`, `config_options::apply` (Task 4).
- Produces:
  - `Translator::new(cwd).translate(&Value) -> Vec<SessionUpdate>`;
  - `extension_ui::{classify(&Value) -> UiKind, cancel_reply(id) -> Value, warning_update(method, title, notices: bool) -> SessionUpdate}`;
  - `TurnUsage`;
  - `usage::usage_update(stats: &Value) -> Option<SessionUpdate>`;
  - `Turn::run(self)`.

- [ ] **Step 1:** Write the failing tests.
  - Unit tests:
    - the translator tests ported from buzz (text, thought, tool lifecycle, write and edit diffs, unknown events produce nothing);
    - `extension_ui`: `dialogs_classify`, `fire_and_forget_ignored`, `warning_is_notice_when_supported`, `warning_is_marked_chunk_otherwise` (`_meta.piAcp.warning == "extension_ui_cancelled"`);
    - `usage`: `sums_assistant_message_end_usage` (100+50, 20+10, 80+40, 5+0 → 150, 30, 120, 5, total 305), `ignores_non_assistant_messages`, `usage_update_from_stats` (`used 60000`, `size 200000`, cost `0.45 USD`), `no_update_when_context_tokens_null`.
  - Black-box tests:
    - `text_and_thoughts_stream_before_end_turn`;
    - `bash_tool_lifecycle_statuses` (`tool_call` kind `execute`, then `in_progress`, then `completed` with the text);
    - `edit_produces_one_diff_per_edit_resolved_against_cwd`;
    - `write_produces_new_file_diff`;
    - `prompt_during_turn_is_rejected` (fixture `__wait_for__: "abort"`; the second prompt gives `-32003`);
    - `cancel_aborts_and_stops_cancelled`;
    - `cancel_with_no_turn_sends_abort_silently` (the stdin log has `abort`; then a prompt is sent, and the first frame the client receives belongs to that prompt's turn, which ends with `end_turn`);
    - `dialog_cancelled_with_notice` (initialize with `clientCapabilities.session.notices: {}`; the stdin log contains `{"type":"extension_ui_response","id":"ui-1","cancelled":true}`; one `notice` update with `description` containing `select` and `Which flavor?`; the stop reason is `end_turn`);
    - `dialog_cancelled_without_notice_support`;
    - `fire_and_forget_produces_nothing` (no stdin reply, no update);
    - `dialog_outside_turn_is_cancelled_and_warned` (the fixture emits an `input` request right after `get_state` on spawn; the stdin log has the cancellation, and a warning update for the session arrives before any prompt);
    - `dialog_without_id_warns_without_reply`;
    - `usage_reported_in_prompt_meta`;
    - `usage_update_sent_before_prompt_response`;
    - `thinking_change_between_turns_applies_before_next_prompt` (the stdin log has `set_thinking_level` `low` before the next `prompt`; one pid);
    - `thinking_change_during_turn_applies_without_restart` (fixture `turn-thinking-change` pauses with `__wait_for__: "set_thinking_level"`; the test sends `set_config_option thinkingLevel=high` mid-turn and receives its response before the prompt response; the stdin log shows `set_thinking_level` before the turn settles; the `set_config_option` response has `thinkingLevel` current value `high`; one pid for both prompts. The fixture scripts `get_state` twice: the first entry, used by `session/new`, reports `low`; the second, used by the refresh in `set_config_option`, reports `high`).

  Run them; expect FAIL.
- [ ] **Step 2:** Port `translator.rs` from buzz (unchanged mapping).
- [ ] **Step 3:** Implement `extension_ui.rs` and the warning text according to design D8.
- [ ] **Step 4:** Implement `usage.rs`: sum `message_end` events whose `message.role == "assistant"`, using `message.usage.{input,output,cacheRead,cacheWrite}`.
- [ ] **Step 5:** Implement `turn.rs` and wire `session/prompt` and `session/cancel`.
  - The turn sends `prompt` and drains events. On each event:
    - an `extension_ui_request` dialog → write `cancel_reply` to pi and send the warning;
    - `message_end` → add it to `TurnUsage`;
    - other events → translate and send.
  - On `agent_settled`, the turn calls `get_session_stats` (2 s), sends the `usage_update` when present, and answers `{stopReason, _meta: {piAcp: {usage}}}`.
  - Stop reasons follow design D10, and a `handled` disposition ends the turn at once.
  - **Event ownership:** each session has one `EventTap { rx: Option<Receiver>, generation: u64 }` behind a mutex, plus one idle drain task per runtime generation.
    - The idle task loops on `rx` while it holds it. It answers dialogs (cancel reply plus warning) and drops every other event, since nothing streams outside a turn.
    - `start_prompt` signals the idle task through a `tokio::sync::Notify`. The idle task puts `rx` back into the tap and parks, and the turn then takes `rx`.
    - When the turn ends, its `Drop` returns `rx` (when the generation still matches) and wakes the idle task.
    - Respawn bumps the generation and starts a new idle task, so stale holders discard their receiver.
  - **Config changes:** `session/set_config_option` is handled inline in the read loop. It sends `set_model` or `set_thinking_level` immediately through `PiRuntime::call`. It is never deferred to the next prompt and never queued behind the turn, because `call` is id-correlated (Task 4) and the turn only reads the events channel. Its response therefore reaches the client while the turn is still streaming.
- [ ] **Step 6:** Run `cargo test -p pi-acp`; expect PASS. Commit: `feat(pi-acp): turn streaming, extension UI warnings and usage`.

---

## Task 6: Crash recovery — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Create: `crates/pi-acp/tests/crash_resume.rs`, fixtures `crates/pi-acp/tests/fixtures/{crash-resume,crash-resume-empty,turn-close}.jsonl`
- Modify: `crates/pi-acp/src/session.rs`, `crates/pi-acp/src/turn.rs`, `crates/pi-acp/src/agent.rs`

**Interfaces:**
- Consumes: `Session`, `Turn`, `PiRuntime::reap` (Tasks 4 and 5).
- Produces: `Session::respawn(&mut self, outbound: &Outbound) -> Result<(), AcpError>`.

- [ ] **Step 1:** Write the failing black-box tests:
  - `crash_mid_turn_ends_turn_then_respawns_with_same_flags`:
    - the exit gate fires mid-replay;
    - the first prompt gets a crash-notice chunk and `end_turn`;
    - the second prompt runs on a new pid whose argv is byte-equal to the first and whose `PI_ACP_MCP_SERVERS` env is equal;
  - `respawn_with_empty_conversation_reports_context_loss`: the respawned `get_state.messageCount = 0`, and a chunk containing `context` precedes the turn's own updates;
  - `no_zombie_after_crash_cycles`: after three crash and resume cycles, `ps -o stat= -p <pid>` for each logged pid is either empty (fully reaped) or does not start with `Z`;
  - `close_during_turn_settles_prompt`.

  Run them; expect FAIL.
- [ ] **Step 2:** Implement close during a turn in `agent.rs` and `turn.rs`:
  1. `session/close` removes the session from the table and sets the turn's `closed` flag (`AtomicBool` in `TurnState`), then calls `runtime.reap()`.
  2. The turn sees the events channel close, skips the crash notice because `closed` is set, and answers its prompt with `stopReason: end_turn`.
  3. After that it sends no frame for the session. The outbound send of later updates is suppressed by checking `closed`.
  4. The `session/close` response is sent after `reap()` returns.
- [ ] **Step 3:** Implement `Session::respawn`:
  1. reap;
  2. spawn from the stored `SpawnSpec`, rewriting the extension file if it is missing;
  3. `get_state`, and send the context-loss chunk when the session had messages (track `had_messages` after each settled turn) but now has 0;
  4. refresh the options;
  5. swap the tap generation.

  In `start_prompt`, call it when `runtime.is_exited()`. The crash chunk text follows buzz and adds no Buzz wording.
- [ ] **Step 4:** Run `cargo test -p pi-acp`; expect PASS. Commit: `feat(pi-acp): respawn and resume after a pi crash`.

---

## Task 7: CI, release and documentation — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Easy
**Blocked by:** Task 6 (as tasks.md group 7: the README documents the behaviour of groups 3–6, and the real-pi test needs the full adapter)

**Files:**
- Create: `.github/workflows/pi-acp-ci.yml`, `.github/workflows/pi-acp-release.yml`, `crates/pi-acp/README.md`, `crates/pi-acp/tests/real_pi.rs`, `crates/pi-acp/tests/support/stub_mcp_server.ts`
- Modify: `README.md` (one line pointing to `crates/pi-acp/README.md`)

**Interfaces:**
- Consumes: the whole public contract (Contracts).

- [ ] **Step 1:** Write `pi-acp-ci.yml`:
  - triggers: `pull_request` and `push` to `main`, with `paths: [crates/**, Cargo.toml, Cargo.lock, .github/workflows/pi-acp-ci.yml]`;
  - one job on `ubuntu-latest` running `dtolnay/rust-toolchain@stable` (rustfmt, clippy), `Swatinem/rust-cache`, `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test --workspace`.
- [ ] **Step 2:** Write `pi-acp-release.yml`:
  - copy buzz's `release.yml`, with the tag filter `pi-acp-v*`;
  - the four targets;
  - archive name `pi-acp-${GITHUB_REF_NAME#pi-acp-}-<target>` → `pi-acp-v<semver>-<target>.tar.gz`, containing `pi-acp` and `crates/pi-acp/README.md`;
  - the scratch `--version` smoke test for both musl targets;
  - `softprops/action-gh-release`.
- [ ] **Step 3:** Validate both workflows with `bunx --bun @action-validator/cli .github/workflows/pi-acp-ci.yml` (and the same for release); expect no errors.
- [ ] **Step 4:** Write `crates/pi-acp/README.md`:
  - install and build;
  - the `initialize` capabilities;
  - the `_meta.piAcp` contract with examples;
  - the MCP rule under an allowlist (`mcp__<server>__*` must be listed);
  - the `PI_ACP_PI_BIN` and `PI_ACP_PI_CANDIDATES` env vars;
  - the error code table;
  - usage and warning `_meta`;
  - the fake-pi contract;
  - how to run the real-pi test.
- [ ] **Step 5:** Write `tests/real_pi.rs`.
  - `#[ignore]`; it also skips unless `PI_ACP_REAL_PI=1`.
  - It opens a session against the real pi on PATH, with a stdio MCP server `stub` (`bun crates/pi-acp/tests/support/stub_mcp_server.ts`, which answers `initialize`, `tools/list` with one tool `echo`, and `tools/call` by appending to `$STUB_LOG`).
  - It uses `_meta.piAcp.tools: ["mcp__stub__*"]` and prompts `Call the echo tool with text "hi".`
  - It asserts that `$STUB_LOG` contains `tools/call` and that a `tool_call` titled with `mcp__stub__echo` streamed.

  Run it: `PI_ACP_REAL_PI=1 cargo test -p pi-acp --test real_pi -- --ignored`. Expect PASS on a machine with pi ≥ 1.0.4 and a configured model. Record the outcome in `apply.md`; when the environment lacks a model, record the reason as an E2E limitation.
- [ ] **Step 6:** Run `cargo test --workspace`; expect PASS (the real-pi test is ignored). Commit: `ci(pi-acp): CI, release workflow, README and real-pi MCP test`.

---

## Scenario → test

- Version flag → `tests/stdio_transport.rs::version_flag_prints_version_without_stdin`
- Malformed frame → `tests/stdio_transport.rs::malformed_frame_gets_parse_error_and_loop_continues`
- Clean exit on EOF → `tests/stdio_transport.rs::stdin_eof_exits_zero`
- Supported pi → `tests/initialize.rs::initialize_advertises_capabilities_with_supported_pi`
- pi missing → `tests/initialize.rs::initialize_fails_when_pi_missing`
- pi too old → `tests/initialize.rs::initialize_fails_when_pi_too_old`
- pi version unreadable → `tests/initialize.rs::initialize_fails_when_version_unparseable`
- New session spawns pi → `tests/session_launch.rs::new_session_spawns_pi_with_rpc_and_session_id`
- Concurrent sessions are isolated → `tests/session_launch.rs::concurrent_sessions_spawn_separate_processes`
- Relative cwd → `tests/session_launch.rs::relative_cwd_is_rejected_without_spawn`
- Resume after adapter restart → `tests/session_lifecycle.rs::resume_after_adapter_restart_spawns_same_session_id`
- Unknown session → `tests/session_lifecycle.rs::resume_unknown_session_is_not_found`
- Close terminates pi → `tests/session_lifecycle.rs::close_terminates_pi_and_forgets_session`
- Close during a turn → `tests/crash_resume.rs::close_during_turn_settles_prompt`
- Crash mid-turn then continue → `tests/crash_resume.rs::crash_mid_turn_ends_turn_then_respawns_with_same_flags`
- Context could not be restored → `tests/crash_resume.rs::respawn_with_empty_conversation_reports_context_loss`
- Text and thoughts stream → `tests/turn_streaming.rs::text_and_thoughts_stream_before_end_turn`
- Tool call lifecycle → `tests/turn_streaming.rs::bash_tool_lifecycle_statuses`
- Prompt while a turn runs → `tests/turn_streaming.rs::prompt_during_turn_is_rejected`
- Edit produces diffs → `tests/turn_streaming.rs::edit_produces_one_diff_per_edit_resolved_against_cwd`
- Write produces a new-file diff → `tests/turn_streaming.rs::write_produces_new_file_diff`
- Cancel a running turn → `tests/turn_streaming.rs::cancel_aborts_and_stops_cancelled`
- Cancel with no turn → `tests/turn_streaming.rs::cancel_with_no_turn_sends_abort_silently`
- Stdio MCP server is callable → `tests/session_launch.rs::stdio_mcp_server_reaches_bridge_env`
- HTTP MCP server is callable → `tests/session_launch.rs::http_mcp_server_reaches_bridge_env`
- End-to-end MCP call with real pi → `tests/real_pi.rs::mcp_server_tool_is_called_by_real_pi` (opt-in)
- No servers declared → `tests/session_launch.rs::no_servers_strip_inherited_mcp_env`
- SSE server rejected → `tests/session_launch.rs::sse_server_is_rejected_without_spawn`
- Servers cannot be delivered → `tests/session_launch.rs::unwritable_bridge_cache_fails_session`
- Tool outside the allowlist is not offered → `tests/session_launch.rs::allowlist_limits_offered_tools`
- Exclude list → `tests/session_launch.rs::exclude_list_is_passed`
- Interactive tools always excluded → `tests/session_launch.rs::interactive_tools_always_excluded`
- Skills are passed → `tests/session_launch.rs::skills_are_passed`
- Allowlist with an MCP pattern → `tests/session_launch.rs::allowlist_with_mcp_pattern_is_verbatim`
- Exclusion wins over the allowlist → `tests/session_launch.rs::exclusion_wins_over_allowlist`
- Interactive tool named in the allowlist → `tests/session_launch.rs::interactive_tool_in_allowlist_stays_excluded`
- Empty or modifier allowlist → `tests/session_launch.rs::empty_or_modifier_allowlist_is_rejected`
- Invalid metadata → `tests/session_launch.rs::invalid_meta_is_rejected_without_spawn`
- Options advertised → `tests/config_options.rs::options_advertised_with_current_values`
- Switch model → `tests/config_options.rs::model_switch_sends_set_model_and_returns_options`
- Thought level change takes effect on the next step → `tests/turn_streaming.rs::thinking_change_during_turn_applies_without_restart`
- Thought level change between turns → `tests/turn_streaming.rs::thinking_change_between_turns_applies_before_next_prompt`
- Unknown value → `tests/config_options.rs::unknown_thinking_value_is_rejected_without_pi_command`
- Usage reported → `tests/usage.rs::usage_reported_in_prompt_meta`
- Context window update → `tests/usage.rs::usage_update_sent_before_prompt_response`
- Dialog cancelled with notice support → `tests/extension_ui.rs::dialog_cancelled_with_notice`
- Dialog cancelled without notice support → `tests/extension_ui.rs::dialog_cancelled_without_notice_support`
- Dialog outside a turn → `tests/extension_ui.rs::dialog_outside_turn_is_cancelled_and_warned`
- Fire-and-forget ignored → `tests/extension_ui.rs::fire_and_forget_produces_nothing`
- Tagged release → `.github/workflows/pi-acp-release.yml` smoke step (verified on the first `pi-acp-v*` tag; `action-validator` in Task 7 Step 3 before then)
- Test suite without pi → CI job `pi-acp-ci.yml` `cargo test --workspace` (runner has no pi, and the harness uses `env_clear`)
