## Why

The worker pool cannot run PiG, the Go port of pi. The upstream `pig-acp` starts no MCP servers, offers only `session/load`, reports no usage and enforces no read-only policy, so it falls back to the `default` profile. A spike showed that `pig --mode rpc` is compatible with what `crates/pi-acp` uses. PiG is worth running only if it stays light: the TypeScript MCP bridge would start Node for every session, while a Go bridge needs neither Node nor Go at run time.

## What Changes

**pi-acp runtime choice**
- From: `pi-acp` accepts no arguments and always launches `pi`.
- To: `pi-acp --runtime <pi|pig>` (default `pi`) launches `pi --mode rpc` or `pig --mode rpc` with the same arguments; discovery, version floor and errors name the chosen runtime.
- Reason: one adapter brings pi's tool policy, skills, MCP, usage, steering and resume to PiG.
- Impact: non-breaking; existing agent rows run `pi-acp` with no arguments.

**MCP bridge for PiG**
- From: ACP MCP servers reach the session through the TypeScript bridge extension.
- To: under `pig`, they reach it through a prebuilt Go bridge (`pi-acp-pig-bridge`) shipped next to `pi-acp`; the TypeScript bridge stays for `pi`.
- Reason: no Node process in a PiG pool session.
- Impact: the pi-acp release archives gain the Go bridge; the repo gains a small Go module built in CI.

**Session-pool `pig` profile**
- Add a `pig` profile, selected for `pi-acp` with `--runtime pig`: pi's steering, usage, skill delivery and read-only enforcement, launch label `PiG (pi-acp)`, command `pi-acp`, arguments `["--runtime", "pig"]`. It joins the known runtimes catalog and gets an opt-in smoke test.
- An agent row on the upstream `pig-acp` keeps the `default` profile; regression tests cover its read-only refusal warning and HTTP MCP skip.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pi-acp`: adapter arguments, runtime discovery, per-session process and MCP bridge requirements change to cover `--runtime pig` and the Go bridge; release binaries include the Go bridge.
- `session-pool`: agent profile selection, profile contents, known runtimes and smoke tests gain the `pig` profile; the upstream `pig-acp` row is specified to keep `default`.

## Impact

- `crates/pi-acp`: `main.rs` (argument), `discovery.rs` (runtime-aware discovery), `agent.rs`, `session.rs`, `launch.rs`, `mcp_bridge.rs` (bridge choice), README, tests.
- New Go module `crates/pi-acp/pig-bridge/` (depends on `github.com/Pi-in-Go/PiG/extensions/sdk` v0.9.5, pinned).
- `.github/workflows/pi-acp-release.yml` and `ci.yml`: build and test the Go bridge.
- `packages/session-pool`: `domain/profiles.ts`, `domain/runtimes` catalog, profile tests, smoke tests and README.
- Operators: PiG must be installed separately (`pig` >= the version set in design); a Node-free PiG uses its own agent directory with only Go extensions.
