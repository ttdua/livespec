## 1. Workspace, transport and fake pi

Blocked by: none

- [x] 1.1 Add a root `Cargo.toml` workspace, `crates/pi-acp/Cargo.toml` (bins `pi-acp` and `fake-pi`) and `.gitignore` entries for `target/`
- [x] 1.2 Implement `--version`/`--help` in `main.rs`, the JSON-RPC classification in `rpc.rs`, and the LF transport with a single outbound queue in `transport.rs`
- [x] 1.3 Implement the `fake-pi` binary (fixture replay, scripted responses, logs of args, env, cwd and stdin, `--version` output, exit gate) and the black-box harness `tests/common/mod.rs`
- [x] 1.4 Black-box tests: version flag, malformed frame, clean exit on EOF

## 2. Initialize and pi discovery

Blocked by: 1

- [x] 2.1 Implement `discovery.rs`: locate pi (env override, PATH, well-known directories), run `--version`, parse it, enforce the 1.0.4 minimum
- [x] 2.2 Implement `initialize` in `agent.rs` with the advertised capabilities and the error codes `-32001` and `-32004`
- [x] 2.3 Tests: supported pi, missing pi, pi too old, version unreadable

## 3. Session launch: metadata, flags and MCP bridge

Blocked by: 1

- [x] 3.1 Implement `session_meta.rs`: parse and validate `_meta.piAcp` (tools, excludeTools, skills, title)
- [x] 3.2 Implement `mcp_bridge.rs`: ACP `McpServer` (stdio, HTTP) → bridge entries with `exposure: "direct"`, reject SSE, serialize `PI_ACP_MCP_SERVERS`
- [x] 3.3 Write `extension/pi-acp-bridge.ts`, embed it with `include_str!`, and materialize it atomically in the cache directory
- [x] 3.4 Implement `launch.rs`: `SpawnSpec` → argv and env (`--mode rpc`, `--session-id`, `--tools`, `--exclude-tools` with `INTERACTIVE_TOOLS`, `--skill`, `--name`, `-e`, env set or removed)
- [x] 3.5 Unit tests for the metadata validation, the bridge mapping and the argv/env building

## 4. pi runtime, session lifecycle and config options

Blocked by: 2, 3

- [x] 4.1 Implement `runtime.rs`: spawn from `SpawnSpec`, id-correlated `call`/`notify`, read loop with an events channel, exit marker, `reap`
- [x] 4.2 Implement `config_options.rs`: build the `model` and `thinkingLevel` options from pi, apply `set_config_option`, validate against the advertised values
- [x] 4.3 Implement `session.rs` plus `session/new`, `session/resume` (with the empty-conversation check) and `session/close` in `agent.rs`
- [x] 4.4 Black-box tests: new session spawn flags, concurrent sessions, relative cwd, resume after adapter restart, unknown session on resume, close, tools, exclude list, skills, interactive exclusion, exclusion over allowlist, interactive tool in allowlist, MCP stdio and HTTP env, no MCP env leak, SSE rejected, bridge not writable, invalid meta, options advertised, model switch, unknown option value

## 5. Turns: streaming, diffs, cancel, extension UI and usage

Blocked by: 4

- [x] 5.1 Implement `translator.rs`: text and thinking chunks, the tool call lifecycle, write/edit diffs resolved against the cwd
- [x] 5.2 Implement `extension_ui.rs` and route each dialog to a cancel reply plus a session warning (a notice, or a marked message chunk)
- [x] 5.3 Implement `usage.rs`: sum the assistant `message_end` usage, read `get_session_stats`, build `usage_update` and `_meta.piAcp.usage`
- [x] 5.4 Implement `turn.rs` and `session/prompt`/`session/cancel` in `agent.rs`: detached turn, turn-in-flight guard, stop reasons, inline `set_config_option` during a turn
- [x] 5.5 Black-box tests with JSONL fixtures: text and thoughts, tool lifecycle, edit and write diffs, prompt during a turn, cancel, cancel with no turn, dialog with and without notices, dialog outside a turn, fire-and-forget ignored, usage response and usage update, thought level change during and between turns

## 6. Crash recovery

Blocked by: 5

- [x] 6.1 Respawn pi with the same `SpawnSpec` on the next prompt after an exit; emit the crash notice and the context-loss notice
- [x] 6.2 Black-box tests: crash mid-turn then continue (same flags and MCP env), context could not be restored, no zombie processes

## 7. CI, release and documentation

Blocked by: 6

- [ ] 7.1 Add `.github/workflows/pi-acp-ci.yml` (path-filtered; fmt, clippy, test)
- [ ] 7.2 Add `.github/workflows/pi-acp-release.yml` (tag `pi-acp-v*`, four targets, scratch smoke test, archives and checksums)
- [ ] 7.3 Add `crates/pi-acp/README.md` (install, `_meta.piAcp` contract, MCP rule under an allowlist, env vars, error codes, fake-pi contract) and an opt-in real-pi MCP test behind `PI_ACP_REAL_PI=1`
