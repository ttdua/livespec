## Context

- `brainstorm.md` records the intent, the scope, the goals and the decisions taken with the user.
- This document records how the adapter is built.
- The reference implementation is `naicoi92/buzz-pi-acp`: about 3.8k lines of Rust in `crates/pi-acp/src/{agent,runtime,translator,transport,rpc,pi,mcp}.rs`, plus a fake-pi stub and black-box stdio tests. It is not copied file by file. Its proven parts are kept, and the parts that are specific to Buzz are dropped.
- The parts that are kept:
  - the stdio JSON-RPC framing;
  - the pi RPC correlation by `id`;
  - the event translator;
  - respawn and resume after a crash;
  - the fake-pi contract.
- Facts that shape the design:
  - **pi 1.8 docs:**
    - `--tools` keeps MCP tools unless an entry starts with `mcp__`;
    - `--exclude-tools` removes tools, including MCP tools, after every other selection option;
    - both flags accept `*` patterns from 1.0.4;
    - `pi.registerMcpServer` accepts stdio (`command`, `args`, `env`, `cwd`) and HTTP (`url`, `headers`) servers, and their tools are named `mcp__<server>__<tool>`;
    - an MCP server's default exposure is `codemode`, which declares no tool to the model;
    - `get_session_stats` returns cumulative `tokens.{input,output,cacheRead,cacheWrite}`, `cost` and `contextUsage`;
    - each assistant `message_end` carries `usage`.
  - **ACP schema crate `agent-client-protocol-schema` 1.22 (through `agent-client-protocol` 5.6), all stable:**
    - `SessionCapabilities.resume` and `.close`;
    - `McpCapabilities.http`;
    - `SessionUpdate::UsageUpdate {used, size, cost}`;
    - `SessionUpdate::Notice {severity: warning, title, description}`, which may only be sent when the client advertises `session.notices`.

    Per-turn token usage on `PromptResponse.usage` is gated behind `unstable_end_turn_token_usage`.

## Goals / Non-Goals

**Goals:**

- Every requirement in `specs/pi-acp/spec.md`.
- Hermetic tests at the stdio boundary.
- Small, focused modules, each with one responsibility.

**Non-Goals:**

- ACP v2 and Windows.
- `session/load` (history replay), `session/list`, fork.
- Permission requests (`session/request_permission`); pi does not ask for permission in RPC mode.
- Client file system and terminal capabilities.
- Image and audio prompts.
- The Buzz credential checks, the `none → off` alias, and `PI_ACP_PROFILE`.

## Decisions

### D1. Crate and workspace layout

- `Cargo.toml` at the root declares a workspace with one member, `crates/pi-acp`.
- The edition is 2024 and `rust-version` is pinned to the stable toolchain used in CI.
- The release profile uses `lto = "thin"` and `strip = true`.
- The binaries are `pi-acp` (shipped) and `fake-pi` (test only, never packaged).
- The modules split by responsibility:

  | Module | Responsibility |
  |---|---|
  | `main.rs` | flags (`--version`, `--help`), runtime bootstrap |
  | `transport.rs` | LF JSON-RPC framing over stdio, a single outbound queue |
  | `rpc.rs` | JSON-RPC classification and envelopes |
  | `agent.rs` | ACP method dispatch; owns the session table |
  | `session.rs` | one ACP session: spawn spec, runtime handle, turn state, respawn |
  | `turn.rs` | one prompt turn: drive pi, stream updates, settle, report usage |
  | `runtime.rs` | the `pi --mode rpc` child: spawn, `call`/`notify`, read loop, reap |
  | `extension_ui.rs` | classify `extension_ui_request` and build the cancel reply and the warning |
  | `translator.rs` | pi events → `SessionUpdate` (chunks, thoughts, tool calls, diffs) |
  | `config_options.rs` | the model and thinkingLevel options: build, split, apply |
  | `session_meta.rs` | parse and validate `_meta` (tools, excludeTools, skills, title) |
  | `launch.rs` | pure: the `SpawnSpec` → argv and env for pi |
  | `mcp_bridge.rs` | ACP `McpServer` → bridge entries; the embedded extension file |
  | `usage.rs` | per-turn usage accumulation → `UsageUpdate` and the `_meta` usage |
  | `discovery.rs` | locate pi and check its version |

  Pure modules (`launch`, `session_meta`, `mcp_bridge`, `config_options`, `translator`, `usage`, `extension_ui`) have unit tests. The process-level behaviour is covered by black-box tests in `crates/pi-acp/tests/`.

### D2. Use the ACP schema types, own the transport

- Depend on `agent-client-protocol` 5.x with default features (no `unstable`), and use only `schema::v1` types.
- Keep buzz-pi-acp's own LF framing and dispatch loop instead of the crate's connection machinery. Why:
  - it controls the wire exactly (LF only, CRLF tolerated, a 16 MiB frame cap);
  - one outbound queue guarantees that a turn's updates precede its `session/prompt` response;
  - it is already proven.
- Alternative: the crate's `AgentProtocolRouter`. Rejected: more abstraction than one stdio agent needs, and an API that changed across 2.x to 5.x.

### D3. Session identity and resume

- `session/new` mints the ACP `sessionId` as a UUID v4.
- pi is spawned with `--session-id <sessionId>`, so pi's own session file is keyed by the same id in the session's cwd.
- **Resume:** `session/resume {sessionId, cwd, mcpServers, _meta}` spawns pi with the same `--session-id` in `cwd`, which opens the existing pi session. The adapter needs no persisted table and resumes across adapter restarts (the workbench's "continues across app restarts").
- **Unknown session:** `--session-id` creates a session when none exists, so after the spawn the adapter reads `get_state`. When `messageCount` is 0, there is nothing to resume: the adapter kills the process and answers `-32002` ("resource not found", the ACP convention). This covers both an unknown id and a session that was never prompted; the client should call `session/new` instead.
- `initialize` advertises `sessionCapabilities: {resume: {}, close: {}}`, `loadSession: false` and `mcpCapabilities: {http: true, sse: false}`.
- **Crash respawn** inside a live adapter uses the same `--session-id` spawn. buzz-pi-acp's `switch_session` path is no longer needed. When the restored session is missing, the turn starts fresh and an `agent_message_chunk` notice reports the lost context, as in buzz ADR 0002.
- Alternative: keep an adapter-side map from session id to `sessionFile`. Rejected: it cannot survive an adapter restart without extra storage.

### D4. `_meta` contract for `session/new` and `session/resume`

The keys live under one namespaced object, `_meta.piAcp`, so they cannot collide with other clients' keys:

```json
{"_meta": {"piAcp": {
  "tools": ["read", "bash", "mcp__livespec__*"],
  "excludeTools": ["write"],
  "skills": ["/abs/path/skill-a", "/abs/path/skill-b"],
  "title": "change per-ip-cap · main"
}}}
```

- Every key is optional. An absent key leaves pi's default.
- Entries are pi tool names or `*` patterns. The adapter does not interpret patterns; pi does.
- Validation is done at the trust boundary, and any failure is `-32602` with the offending key named:
  - `tools` and `excludeTools` are arrays of non-empty strings with no comma;
  - `skills` are absolute paths;
  - `title` is a non-empty string.
- Mapping to pi flags:
  - `tools` → `--tools a,b`;
  - `excludeTools` plus the built-in interactive list → `--exclude-tools x,y`;
  - each `skills` entry → `--skill <path>`;
  - `title` → `--name`.
- `--exclude-tools` runs after every other selection, so an entry in both lists is excluded. This is pi's rule, and the adapter adds nothing.
- **Interactive tools:** the built-in list is a constant `INTERACTIVE_TOOLS = ["ask_user_question"]`, always appended to `--exclude-tools`. It is a list, not one name, so that later additions are a one-line change; UI dialogs are still cancelled at runtime in any case (D8).
- **MCP tools under an allowlist:** when `tools` is present, the client names MCP tools itself (`mcp__<server>__*`). This follows pi's documented rule and keeps the adapter from guessing which MCP tools a role may use. The spec states the rule, and the consumer (`session-pool`) is told in the proposal's Impact.

### D5. MCP delivery through an embedded extension

- `crates/pi-acp/extension/pi-acp-bridge.ts` is a pi extension of about 20 lines. It is compiled into the binary with `include_str!`.
- On each spawn, the adapter writes it (when the content differs) to `<cache>/pi-acp/<version>/pi-acp-bridge.ts`:
  - `<cache>` is `$XDG_CACHE_HOME` or `~/.cache`;
  - the file mode is 0644;
  - the write is atomic: a temporary file, then a rename.
- pi is spawned with `-e <that path>` only when the session declares MCP servers.
- The servers travel in the env var `PI_ACP_MCP_SERVERS` as a JSON array of `{name, config}`:
  - `config` is pi's `mcpServers` entry shape:
    - stdio servers carry `{command, args, env}`;
    - HTTP servers carry `{url, headers}`;
  - `exposure: "direct"` is always set, so the tools are declared to the model (MCP servers default to `codemode`, which declares none);
  - the ACP `env` and `headers` name/value arrays are flattened into objects;
  - SSE servers are rejected with `-32602` naming the server, because pi does not support legacy SSE and the adapter advertises `mcpCapabilities.sse: false`. A client that sends one anyway has broken the capability contract, and dropping the server silently would hide that.
- The extension reads the env var at load time and calls `pi.registerMcpServer(name, config)` for each server. A registration that throws, for example because of an invalid name, is reported with `console.error` (stderr) and does not stop the session.
- The env var is removed from pi's environment when the session has no servers, so an inherited value cannot leak.
- On crash respawn and on resume, the session's current servers are re-applied. On resume, the servers from the `session/resume` request win.
- Alternatives:
  - **pass the servers through a temporary `mcp.json`:** rejected, because it writes into pi's config scope;
  - **ship a separate pi package (buzz ADR 0003):** rejected by the issue.

### D6. Model and thinking-level config options

- These are kept from buzz ADR 0004:
  - the `model` option has category `model` and values `provider/id`, split on the first `/`, with `set_model`;
  - the `thinkingLevel` option has category `thought_level` and values from `get_available_thinking_levels`, with `set_thinking_level`.
- The `none → off` alias is dropped: it existed for Buzz, and livespec sends pi's own values.
- After each change, the options are refreshed and returned.
- **A change while a turn is running:** `session/set_config_option` is handled inline by the read loop, not queued behind the turn. pi applies `set_thinking_level` and `set_model` to the next LLM call, which is "between steps" with no restart and no cache-invalidating respawn.
- An unknown `configId` or a value outside the advertised options is answered with `-32602`.

### D7. Usage reporting

- The turn task sums `usage.{input,output,cacheRead,cacheWrite}` of every assistant `message_end` seen during the turn.
- When the turn settles, the adapter:
  1. calls `get_session_stats` (with a 2 s timeout, best effort);
  2. sends `SessionUpdate::UsageUpdate {used: contextUsage.tokens, size: contextUsage.contextWindow, cost: {amount: cost, currency: "USD"}}` when `contextUsage` is present with a non-null `tokens`;
  3. adds the turn's token sums to the `session/prompt` response as `_meta.piAcp.usage = {inputTokens, outputTokens, cachedReadTokens, cachedWriteTokens, totalTokens}`. The field names mirror ACP's unstable `Usage` type, so a later move to `PromptResponse.usage` is a rename of the location only.
- Alternative: enable `unstable_end_turn_token_usage`. Rejected: the schema calls it "may be removed or changed at any point", and the issue asks only that usage is reported to the client.

### D8. Extension UI: cancel and warn

- The read loop classifies `extension_ui_request` frames:
  - **dialogs** (`select`, `confirm`, `input`, `editor`) get an immediate `{"type":"extension_ui_response","id":…,"cancelled":true}`;
  - **fire-and-forget methods** are dropped with no warning, because they block nothing.
- Each dialog also produces a warning for the session:
  - **when the client advertised `clientCapabilities.session.notices`:** a `SessionUpdate::Notice {severity: "warning", title: "Extension dialog cancelled", description: "<method>: <title>"}`;
  - **otherwise:** an `agent_message_chunk` whose text is `⚠️ pi-acp: extension dialog "<title>" (<method>) was cancelled; no interactive user is available.` and whose `_meta` is `{"piAcp": {"warning": "extension_ui_cancelled", "method": "<method>"}}`. The client can tell it apart from model output by this `_meta`.
- The warning is routed to the session whose pi raised it, even outside a turn. Outside a turn it is still sent as a `session/update` notification.
- Alternative: warnings on stderr only (buzz). Rejected: the issue requires warnings to reach the client.

### D9. pi discovery and version check

- pi is located, in order:
  1. through `PI_ACP_PI_BIN`;
  2. on `PATH`;
  3. in buzz-pi-acp's well-known install directories. GUI parents pass a minimal PATH, and the livespec daemon can be such a parent.
- `initialize` runs `<pi> --version` once, with a 5 s timeout, and caches the result. The output is parsed as the last whitespace-separated token in `major.minor.patch` form.
- Failures are answered with these codes:
  - `-32001` when pi is not found;
  - `-32004` when the version is below 1.0.4, with the message `pi 1.0.4 or newer is required (found X); update with npm install -g @earendil-works/pi-coding-agent`;
  - `-32004` with the raw output when the version cannot be parsed.
- `-32002` is not used for discovery, because ACP uses `-32002` for an unknown session.
- Error codes used by the adapter (server range):

  | Code | Meaning |
  |---|---|
  | `-32001` | pi not found |
  | `-32002` | session not found (ACP convention) |
  | `-32003` | turn already in flight |
  | `-32004` | unsupported pi version |
  | `-32005` | pi runtime failure (spawn, closed pipe, timeout, rejected command, extension file not writable) |

### D10. Stop reasons and errors in a turn

- A turn ends with:
  - `end_turn` on `agent_settled` with `aborted: false`;
  - `cancelled` when `session/cancel` was received or `agent_settled.aborted` is true.
- When pi exits mid-turn, the turn emits a notice chunk and ends with `end_turn` (buzz ADR 0002). The next prompt respawns pi.
- A second `session/prompt` while a turn runs is answered with `-32003` (turn in flight).
- `prompt` dispositions:
  - `handled` ends the turn at once with `end_turn`;
  - `queued` cannot happen, because the adapter never prompts during a turn.

### D11. CI and release

- **`.github/workflows/pi-acp-ci.yml`:**
  - it runs on pull requests and on `main` when `crates/**`, `Cargo.toml`, `Cargo.lock` or the workflow file changes;
  - its steps are `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test --workspace`.
- **`.github/workflows/pi-acp-release.yml`:**
  - it runs on tags `pi-acp-v*`;
  - its matrix is `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-unknown-linux-musl` and `aarch64-unknown-linux-musl`, with `cross` for musl;
  - the static Linux binaries are checked with `--version` in a `FROM scratch` image;
  - it produces `.tar.gz` and `.sha256` files attached to the GitHub release.

  This is buzz's workflow, retargeted to the new tag prefix.
- The crate version (`CARGO_PKG_VERSION`) is the release version.

## Risks / Trade-offs

- [pi RPC schema drift across 1.x] → serde ignores unknown fields. The fake-pi fixtures follow the 1.8 docs, and the version check refuses releases before 1.0.4.
- [`--session-id` refuses an id used in another cwd] → `session/resume` must send the original cwd, which is ACP's own rule. A mismatch surfaces as pi's error, mapped to `-32002`.
- [The extension cache directory is not writable] → if the write fails, `session/new` fails with `-32005` naming the path. It never silently drops MCP.
- [A new interactive tool appears in pi or an extension] → D8 still cancels its dialogs at runtime, and adding the tool's name to `INTERACTIVE_TOOLS` is a one-line change.
- [An allowlist without `mcp__` patterns removes MCP tools] → this is documented in the spec and the consumer's contract, and a test asserts the produced argv.
- [The usage `_meta` location is not standard] → its field names mirror ACP's `Usage`, so the migration is a move of location only.
- [Two toolchains in one repository] → path-filtered CI and a separate tag prefix keep them independent.

## Migration Plan

New binary, nothing to migrate. Rollback means not wiring `pi-acp` into the worker pool.

## Open Questions

None.
