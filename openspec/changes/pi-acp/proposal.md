## Why

The livespec worker pool drives every coding agent over ACP. pi has no ACP mode, only `pi --mode rpc`, so the workbench cannot run Shaping sessions, change main sessions or subagents on pi without an adapter (D10). buzz-pi-acp proves the approach but targets Buzz: it bridges stdio MCP servers only, it needs a separately installed MCP package, it has no per-session tool or skill control, and it reports no usage. This is a wave 0 change with no dependencies, so it can be built and released before the session pool needs it.

## What Changes

- A new Rust crate `crates/pi-acp` under a root Cargo workspace. It builds one `pi-acp` binary that speaks ACP v1 over stdio.
- One `pi --mode rpc` process per ACP session:
  - `session/new`, `session/resume` and `session/close`;
  - when pi dies, the session survives, and the next prompt respawns pi and resumes its session file.
- Streaming of message chunks, thoughts, and tool calls (with structured diffs for `write` and `edit`).
- `mcpServers` from `session/new` and `session/resume`, both stdio and HTTP, reach pi through a small pi extension that is embedded in the binary and calls `pi.registerMcpServer`. Nothing is installed by hand.
- Per-session `_meta` carries:
  - a tool allowlist, mapped to pi's `--tools`;
  - a tool exclude list, mapped to `--exclude-tools`;
  - skill paths, mapped to `--skill`.

  pi's known interactive tools are always excluded.
- Config options:
  - `model` (`provider/id`);
  - `thinkingLevel` (category `thought_level`), applied between steps without restarting pi.
- Usage per turn (input, output, cache read and cache write tokens) is reported to the client, together with a context-window update.
- Every dialog-class `extension_ui_request` is cancelled at once and reported to the client as a warning.
- pi ≥ 1.0.4 is required; an older pi fails `initialize` with an actionable error.
- CI for the crate, and a release workflow for macOS (arm64, x64) and Linux (x64, arm64, static musl).

## Capabilities

### New Capabilities

- `pi-acp`: the ACP v1 agent adapter for pi. It covers:
  - initialize and pi discovery;
  - the session lifecycle;
  - turn streaming;
  - MCP server delivery;
  - per-session tools and skills;
  - model and thinking-level config options;
  - usage reporting;
  - headless handling of extension UI;
  - crash recovery;
  - release artifacts.

### Modified Capabilities

None: `openspec/specs/` has no living specs yet.

## Impact

- **New code:**
  - `Cargo.toml` (workspace) at the repository root;
  - `crates/pi-acp/` (adapter, fake-pi test binary, fixtures, embedded extension);
  - `.github/workflows/pi-acp-ci.yml`;
  - `.github/workflows/pi-acp-release.yml`.
- **Dependencies (Rust):**
  - `agent-client-protocol` 5.x (ACP schema types);
  - `tokio`, `serde`, `serde_json`, `thiserror`.

  No JavaScript dependency: the embedded extension uses only pi's extension API.
- **Coexistence with `repo-scaffold` (#2):** the Bun workspace and `bun run check` are untouched. The Rust CI runs only when `crates/**` or the root Cargo files change.
- **Consumers:** the `session-pool` and `model-pools` changes will start `pi-acp` as the pi entry of the worker pool, and they rely on the `_meta` keys and the config option ids defined here.
- **Runtime requirement:** pi ≥ 1.0.4 installed on the machine.
