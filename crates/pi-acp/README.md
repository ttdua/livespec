# pi-acp

An [Agent Client Protocol](https://agentclientprotocol.com) (ACP, protocol v1)
adapter for the [pi](https://github.com/badlogic/pi-mono) coding agent. It
speaks ACP over stdio and drives one `pi --mode rpc` process per session.

Supported: pi >= 1.0.4, macOS and Linux.

## Install

Download `pi-acp-v<semver>-<target>.tar.gz` from the GitHub release for tag
`pi-acp-v<semver>` (targets: `aarch64-apple-darwin`, `x86_64-apple-darwin`,
`x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl`; each has a
`.sha256`). The archive contains `pi-acp`, this README and the repository's
`LICENSE.md` (PolyForm Strict License 1.0.0).

Or build from source:

```sh
cargo build --release -p pi-acp   # -> target/release/pi-acp
```

```sh
pi-acp --version   # pi-acp <version>
pi-acp --help
```

Point your ACP client at the `pi-acp` executable (no arguments for pi; `--runtime pig` or `--runtime=pig` for PiG). stdout
carries protocol frames only; diagnostics go to stderr.

## pi discovery

Order: `PI_ACP_PI_BIN`, then `PATH`, well-known install directories, then
`PI_ACP_PI_CANDIDATES`.

| Variable               | Meaning                                                            |
| ---------------------- | ------------------------------------------------------------------ |
| `PI_ACP_PI_BIN`        | Absolute path of the pi executable. Highest priority.              |
| `PI_ACP_PI_CANDIDATES` | Extra `:`-separated directories, probed after the well-known ones. |

`initialize` runs `pi --version`; a missing or too-old pi fails there.

## PiG discovery (`--runtime pig`)

`pi-acp --runtime pig` drives `pig --mode rpc` instead. PiG never reads the
`PI_ACP_PI_*` variables. Order: `PI_ACP_PIG_BIN`, then `PATH`, well-known
install directories (`$HOME/.local/bin`, `/opt/homebrew/bin`,
`/usr/local/bin`), then `PI_ACP_PIG_CANDIDATES`.

| Variable                | Meaning                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `PI_ACP_PIG_BIN`        | Absolute path of the pig executable. Highest priority.             |
| `PI_ACP_PIG_CANDIDATES` | Extra `:`-separated directories, probed after the well-known ones. |

`pig --version` prints the Pi version PiG tracks, and the same floor
(>= 1.0.4) applies. Any other argument exits 2 with the help text.

## `initialize` result

```json
{
  "protocolVersion": 1,
  "agentCapabilities": {
    "loadSession": false,
    "promptCapabilities": {},
    "mcpCapabilities": { "http": true, "sse": false },
    "sessionCapabilities": { "resume": {}, "close": {} }
  },
  "agentInfo": { "name": "pi-acp", "version": "<version>" },
  "authMethods": [],
  "_meta": { "steering": { "supported": true } }
}
```

## Sessions and `_meta.piAcp`

`session/new` and `session/resume` accept `_meta.piAcp` (unknown keys are
ignored; a non-object `piAcp` is `-32602`):

| Key            | Type       | Effect                                                    |
| -------------- | ---------- | --------------------------------------------------------- |
| `tools`        | `string[]` | Allowlist, passed to pi as `--tools`.                     |
| `excludeTools` | `string[]` | Denylist, passed as `--exclude-tools`. Wins over `tools`. |
| `skills`       | `string[]` | Absolute skill paths, one `--skill` each.                 |
| `title`        | `string`   | Session name, passed as `--name`.                         |

`ask_user_question` is always excluded, even when named in `tools`.

`tools` must be a non-empty list of tool names: an empty array, blank entries
and `+x` / `-x` modifier entries are rejected with `-32602`. Blank
`excludeTools` entries are rejected too.

```json
{
  "method": "session/new",
  "params": {
    "cwd": "/abs/project",
    "mcpServers": [],
    "_meta": {
      "piAcp": {
        "tools": ["read", "bash", "mcp__docs__*"],
        "excludeTools": ["write"],
        "skills": ["/abs/skills/review"],
        "title": "Review"
      }
    }
  }
}
```

`cwd` must be absolute. `session/resume` respawns pi with the same session id
(it must be a valid pi id: letters, numbers, `.`, `_`, `-`, starting and ending
with a letter or number; otherwise `-32602`). Resuming a session with no
persisted conversation answers `-32002`. The context-loss notice is only sent
when the adapter respawns pi after a crash and the conversation cannot be
restored.

## MCP servers

stdio and HTTP servers from `mcpServers` are exposed to pi through an embedded
bridge extension (exposure `direct`), written to
`${XDG_CACHE_HOME:-~/.cache}/pi-acp/<version>/pi-acp-bridge.ts`. SSE servers
are rejected with `-32602`.

### PiG (`--runtime pig`)

PiG needs no Node. pi-acp writes the servers to a 0600 JSON file in a fresh
0700 directory under `${XDG_CACHE_HOME:-~/.cache}/pi-acp/<version>/pig-mcp/`,
passes its path in `PI_ACP_MCP_SERVERS_FILE` and loads the prebuilt Go
extension `pi-acp-pig-bridge` with `-e`. The bridge reads and deletes the file,
then registers each server with PiG (PiG >= 0.9.5; the version is not probed).
The adapter also removes the file on close, on a failed start and before a
respawn (which writes a fresh one); a file is left behind only if the adapter
is killed with SIGKILL between write and read.

The bridge ships in the release archive next to `pi-acp`. Build it with
`go build -trimpath -o pi-acp-pig-bridge .` in `crates/pi-acp/pig-bridge`
(`CGO_ENABLED=0`). `PI_ACP_PIG_BRIDGE` overrides its path; otherwise the
adapter looks next to its own executable, then next to the canonical path of
it (so a symlinked install such as Homebrew's still finds the bridge). A missing bridge
fails `session/new` and `session/resume` with `-32005`, only when the request
declares MCP servers.

PiG uses its own agent directory unless `PIG_USE_PI_DIRS=1`, so a Node-free
setup logs in there. TypeScript user extensions still need Node >= 22.13.

MCP servers from the user's own pi configuration (`~/.pi/agent/mcp.json`,
trusted project `.pi/mcp.json`) are still loaded by pi; pi-acp only guarantees
it passes none from its own environment.

**Allowlist rule:** when `_meta.piAcp.tools` is set, MCP tools are only
offered if the list contains matching `mcp__<server>__*` (or exact
`mcp__<server>__<tool>`) entries.

## Config options

| `configId`      | Category        | Values              |
| --------------- | --------------- | ------------------- |
| `model`         | `model`         | `<provider>/<id>`   |
| `thinkingLevel` | `thought_level` | pi levels, verbatim |

A `thinkingLevel` change is forwarded to pi at once, but it never alters the
assistant message being generated: pi reads the level when it prepares its next
LLM request (after the current message and its tool calls, before queued
steering messages). To apply a level before the next Input, send
`session/set_config_option` before that `session/prompt`. Deciding _when_ to
change effort is the client's job. An unknown value is rejected without
touching pi.

Steering a running turn is covered in [Steering](#steering).

## Steering

`_session/steering` adds a message to the running turn.

- Params: `sessionId`, `prompt` (content blocks; at least one `text` block;
  text blocks are joined with newlines, other blocks are ignored) and an
  optional `_meta.steering.idleBehavior`. Only `promptRequired` is accepted;
  any other value is `-32602`.
- Result `{"outcome": "injected"}`: pi queued or consumed the message. An
  `injected` steer is never dropped by the adapter.
- Result `{"outcome": "promptRequired", "reason": "noRunningTurn"}`: no turn
  is running, or it is already ending. pi gets nothing; send
  `session/prompt` instead.

The adapter sends no `session/update` for a steered message, and it does not
report whether pi has read it. If pi has not taken a steer when the turn ends,
the steer stays in pi's queue and pi takes it in the next run.

Known limits:

- pi's steering mode is not changed (`set_steering_mode` is never sent).
- When pi exits mid-turn, a steer still queued in the dead pi is lost with
  it; the `injected` answer of a steer racing the exit may arrive after the
  prompt response.
- A `steer` that times out is answered `-32005`, but pi may still queue it;
  a client that sends the Input again can then deliver it twice.

## Usage and warnings

- The `session/prompt` response carries `_meta.piAcp.usage`:
  `{inputTokens, outputTokens, cachedReadTokens, cachedWriteTokens, totalTokens}`
  (`totalTokens` is the sum of the four).
- When pi knows the context window, a `usage_update` is sent before the
  response.
- Extension dialogs (`select`, `confirm`, `input`, `editor`) cannot be shown:
  they are cancelled and a warning is emitted. Clients that advertise
  `clientCapabilities.session.notices` get a `Notice` update; others get an
  `agent_message_chunk` with
  `_meta: {"piAcp": {"warning": "extension_ui_cancelled", "method": "<method>"}}`.
- The adapter's other notices are `agent_message_chunk`s marked the same
  way in `_meta.piAcp.warning`: `"runtime_exited"` when pi exits during a
  turn, `"context_lost"` when a restarted pi cannot restore the session's
  earlier context. A chunk without the marker is the agent's own text.

## Errors

| Code                         | Meaning                                                                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `-32001`                     | pi not found                                                                                                                                  |
| `-32002`                     | session not found (`data.sessionId`), or a closed id in `_session/steering`                                                                   |
| `-32003`                     | a turn is already in flight (`session/prompt`; use `_session/steering`)                                                                       |
| `-32004`                     | unsupported pi version (minimum 1.0.4)                                                                                                        |
| `-32005`                     | pi runtime failure, or pi refused a `_session/steering` `steer`                                                                               |
| `-32602`                     | invalid params (bad `_meta.piAcp`, relative `cwd`, SSE server, invalid `_session/steering` params, unknown session id in `_session/steering`) |
| `-32700`, `-32600`, `-32601` | standard JSON-RPC errors                                                                                                                      |

## Testing

`cargo test --workspace` is hermetic: black-box tests spawn `pi-acp` with a
scrubbed environment and a scripted `fake-pi` binary (test-only, not shipped).
`fake-pi` is configured by env vars: `FAKE_PI_VERSION`, `FAKE_PI_FIXTURE`
(JSONL script), `FAKE_PI_EVENT_TRIGGER`, `FAKE_PI_ARGS_LOG`, `FAKE_PI_ENV_LOG`,
`FAKE_PI_CWD_LOG`, `FAKE_PI_STDIN_LOG` (paths may contain `{pid}`),
`FAKE_PI_EXIT_GATE`, `FAKE_PI_EXIT_CODE`, `FAKE_PI_SERVERS_FILE_LOG` (state of
the PiG server file at startup) and `FAKE_PI_FAIL_START_GATE` (one-shot startup
failure). Fixtures live in `crates/pi-acp/tests/fixtures/`.

`PI_ACP_TEST_RPC_TIMEOUT_MS` is a test-only knob on `pi-acp` itself: it
shortens the 10 s pi RPC timeout (read once; absent, empty, zero or
non-numeric values keep the default). Do not set it in production.

### Real pi (opt-in)

`tests/real_pi.rs` starts the real `pi` on `PATH` with a stub stdio MCP server
(`tests/support/stub_mcp_server.ts`, run by `bun`) and checks that pi calls
its `echo` tool. It needs pi >= 1.0.4, a configured model and `bun`; it calls
a real model.

```sh
PI_ACP_REAL_PI=1 cargo test -p pi-acp --test real_pi -- --ignored --nocapture
```

`steer_reaches_a_running_real_pi_turn` (same opt-in) starts a `sleep 8`
bash turn, sends `_session/steering` about 2 s after the first tool call and
checks the answer is `injected`, the turn ends with `end_turn` and the final
answer contains the steered word.

Without `PI_ACP_REAL_PI=1` the tests skip. Both tests run in a temp directory.

`real_pig_mcp_tool_without_node` (`PI_ACP_REAL_PIG=1`, plus `PI_ACP_PIG_BRIDGE`
and a `pig` on `PATH` or `PI_ACP_PIG_BIN`) runs the same MCP check through
PiG with every `node` directory removed from `PATH`.
