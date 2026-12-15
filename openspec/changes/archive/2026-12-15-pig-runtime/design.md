## Context

`crates/pi-acp` drives one `pi --mode rpc` process per ACP session. `discovery.rs` resolves `pi` (`PI_ACP_PI_BIN`, `PATH`, well-known directories, `PI_ACP_PI_CANDIDATES`) and checks `pi --version` >= 1.0.4. `launch.rs` builds the argv (`--mode rpc --session-id --name --tools --exclude-tools --skill -e <bridge>`). `session.rs` writes the embedded TypeScript bridge to `${XDG_CACHE_HOME:-~/.cache}/pi-acp/<version>/pi-acp-bridge.ts` only when the request has MCP servers, and `launch.rs` passes the server list in `PI_ACP_MCP_SERVERS`. `main.rs` rejects every argument except `--version` and `--help`.

In `packages/session-pool`, `domain/profiles.ts` maps a program name to a profile (`pi-acp` → `pi`), `knownRuntimes()` derives the launch catalog from the profiles, `server/launch-decision.ts` leaves `readOnly: "none"` agents out of read-only roles and `server/launch.ts` warns about them, and `acp/session-runtime.ts` drops HTTP MCP servers when the agent lacks `mcpCapabilities.http`.

The spike (brainstorm.md) found PiG 0.9.5's RPC compatible. Two PiG facts shape this design:
- PiG checks that an extension's registered name equals its file or directory name (`register:name_mismatch`), so the Go bridge executable and its `sdk.New` name must match.
- `pig --version` prints the Pi version it tracks (`1.9.0`), not the PiG version (`pig diagnose` reports `pig-version: 0.9.5`).

## Goals / Non-Goals

**Goals:**
- `pi-acp --runtime pig` runs PiG with the same argv, events, steering, usage and resume as pi.
- Under `pig`, MCP servers arrive through a prebuilt Go bridge: no Node and no Go at run time.
- A `pig` session-pool profile selected from that launch.
- Build, test and release the Go bridge in the existing pi-acp pipeline.

**Non-Goals:**
- `pig --listen`, a Rust or Go ACP adapter for PiG, changes to upstream `pig-acp`.
- Managing PiG's agent directory, logins or user extensions; porting pi-claude-code (follow-up change).
- Changing the read-only exclusion or the HTTP MCP rule (only regression tests are added).

## Decisions

### D1. `--runtime <pi|pig>` argument on `pi-acp`
`main.rs` accepts `--runtime pi`, `--runtime pig` or `--runtime=<v>` (default `pi`); any other value or argument exits 2 with the help text, as today. A small `Runtime` enum (`Pi`, `Pig`) carries everything that differs: executable name, bin override variable, candidate variable, version floor, display name, install hint and bridge kind. The rest of the adapter takes a `Runtime` instead of hard-coded `pi`.

Alternatives: an environment variable, which the pool cannot see because agent rows carry no environment; a second binary name, which means another artifact and is easily confused with upstream `pig-acp`. Both were rejected in the brainstorm.

### D2. Discovery per runtime
- `pi`: unchanged (`PI_ACP_PI_BIN`, `PATH`, well-known directories, `PI_ACP_PI_CANDIDATES`, floor 1.0.4).
- `pig`: `PI_ACP_PIG_BIN`, then `pig` on `PATH`, then `~/.local/bin` (PiG's standalone installer target), `/opt/homebrew/bin`, `/usr/local/bin`, then `PI_ACP_PIG_CANDIDATES`. The version check runs `pig --version`, which prints the tracked Pi version, against the same 1.0.4 floor. That is the right gate, because it is the RPC protocol version pi-acp depends on.
- `PI_ACP_PI_BIN` is not consulted under `pig`. Separate variables keep one environment able to serve two agent rows (`pi-acp` and `pi-acp --runtime pig`).
- Error messages name the runtime, its variable and its install hint (`pig`: "Install PiG from https://pi-in-go.dev"). The error codes stay `-32001` (missing or invalid) and `-32004` (too old or unreadable).
- Runtime errors after spawn (`runtime.rs`: "the pi process closed while `<command>` was in flight") use the runtime's display name, so a `pig` that exits at startup, for example on an extension load failure, is reported as `the pig process closed while get_available_models was in flight`. PiG's own reason stays on the adapter's stderr, which is inherited, as today.

### D3. The Go bridge `pi-acp-pig-bridge`
- Location: `crates/pi-acp/pig-bridge/`, a Go module (`go.mod`, `go.sum`, `main.go`, `main_test.go`) pinned to `github.com/Pi-in-Go/PiG/extensions/sdk v0.9.5`. It is a standalone extension (`package main`), because a factory extension needs a Go toolchain on the host.
- Behaviour, mirroring the TS bridge: read the server list, delete its source, call `RegisterMcpServer(name, config)` per entry, report malformed input or a rejected registration on stderr and keep going, then `Run()`. `sdk.New("pi-acp-pig-bridge")` matches the executable name (PiG's identity check).
- Server delivery: through a file, not the environment. pi-acp writes the JSON list to a mode-0600 file in a fresh 0700 directory under the cache root, and passes `PI_ACP_MCP_SERVERS_FILE`. The bridge reads it and deletes it. In the spike, the environment variable stayed visible to the session's `bash` tool under PiG, because deleting it in the bridge subprocess does not touch PiG's own environment. The file is gone after the bridge has loaded, and the spike confirmed it. The variable that remains names only a deleted path. pi keeps the TS bridge and `PI_ACP_MCP_SERVERS` unchanged.
- Lookup: `PI_ACP_PIG_BRIDGE` if set, else `pi-acp-pig-bridge` next to the running `pi-acp` executable (`std::env::current_exe`). PiG loads it with `-e <path>` in place of the `.ts` path.
- Missing bridge: `session/new` and `session/resume` with MCP servers fail with `-32005` naming the path and `PI_ACP_PIG_BRIDGE`, mirroring the current "servers cannot be delivered" rule. Without MCP servers the bridge is neither needed nor checked.
- Build: `CGO_ENABLED=0 go build -trimpath` gives a static executable of about 8.7 MB. The spike cross-built it for darwin/arm64, darwin/amd64, linux/amd64 and linux/arm64 from one host.

Alternatives: per-session `mcp.json` agent directories, worktree `.pig/mcp.json` and keeping the TS bridge, all rejected in the brainstorm.

### D4. Release and CI
- `pi-acp-release.yml`: each target job sets up Go (`actions/setup-go`, pinned by SHA and reading `go-version-file` from the bridge's `go.mod`), builds `pi-acp-pig-bridge` for the matching `GOOS`/`GOARCH`, and adds it to the archive next to `pi-acp`. The Linux "runs with no libc" check keeps running `pi-acp --version`, and also checks with `file` that the bridge is a statically linked ELF (the bridge has no standalone mode to execute without PiG).
- `ci.yml`: the `rust` path filter gains `crates/pi-acp/pig-bridge/**`. A `go` job runs `gofmt -l`, `go vet` and `go test ./...` in the bridge module. `ci-ok` waits for it.
- Hermetic tests stay hermetic: Rust black-box tests use a fake `pig` (the existing `fake-pi` binary under another name) and a fake bridge path, so they need no PiG, no Go and no network.

### D5. `pig` profile in session-pool
`ProfileName` gains `"pig"`. The `PIG` profile is the `PI` profile with `name: "pig"`, `launch: { label: "PiG (pi-acp)", command: "pi-acp", args: ["--runtime", "pig"] }`. Same `reportedNames` (`["pi-acp"]`, since `agentInfo.name` stays `pi-acp`), steering `ext`, usage `pi-meta`, delivery `flag`, read-only `exclude`, the same `sessionMeta`. The two share one builder so they cannot drift.

`profileFor` keeps the program-name table and adds one rule: when the program is `pi-acp`, the runtime is read from its arguments (`--runtime pig`, `--runtime=pig`) and `pig` selects the `PIG` profile. Any other value, or none, selects `pi`. An unknown runtime value fails at `initialize` in the adapter itself (exit 2), which the agent check surfaces. The catalog order becomes `pi`, `pig`, `opencode`, `claude`, which needs `knownRuntimes()` to iterate an explicit profile list rather than the program map's values.

`pig-acp` (upstream) is not in the table, so it gets `default`. That gives a read-only refusal with the existing `agent … cannot run read-only roles` warning, and the HTTP MCP skip through the existing capability check. New tests pin both for the command `pig-acp`.

### D6. Smoke tests
`SmokeName` gains `"PIG"`. The `pig` smoke test is the same flow as `pi` (create, turn, resume on a new adapter, turn, input tokens, reviewer leaves no file). `SMOKE_PIG_COMMAND` is typically `pi-acp --runtime pig`. The test adds a stdio stub MCP server to the implementer session and asserts its tool call. The `pig` test spawns the adapter with a `PATH` from which every directory holding `node` is removed, and with `PI_ACP_PIG_BIN` set to the `pig` resolved beforehand (Homebrew often puts `node` and `pig` in one directory), so a pass shows the session needs no Node. The README documents running it with PiG's own agent directory and a provider that is not a TS extension.

### D7. Version floor for PiG
The bridge is built against SDK v0.9.5, and PiG checks extension protocol compatibility when it loads one. The README states "PiG 0.9.5 or newer" and the smoke test is the check. pi-acp does not parse `pig diagnose`: the extension load error is explicit, and a second version probe per `initialize` costs a process spawn for no correctness gain.

## Risks / Trade-offs

- [The Go SDK's extension protocol may change in a later PiG] → the SDK version is pinned, the smoke test runs against the installed PiG, and a load failure is reported by pi-acp as `-32005` naming `pig` (D2), with PiG's own message naming the bridge on stderr. Bumping the SDK is a one-line change plus a release.
- [The repo gains a third toolchain (Go) in CI and release] → it is confined to one module of about 50 lines with its own job; Rust and Bun jobs do not depend on it.
- [The server file holds MCP secrets on disk for a moment] → mode 0600 in a 0700 directory, deleted by the bridge on load and by pi-acp when the session closes or the spawn or its setup fails; only a SIGKILLed adapter can leave one behind (README). This replaces an environment variable that stayed readable for the whole session under PiG.
- [The single smoke run that saw zero usage after resume] → the `pig` smoke test checks usage on both turns; a repeat failure is a pi-acp bug to fix under the existing "Usage per turn" requirement.
- [Users who share pi's directory (`PIG_USE_PI_DIRS=1`) still load TS extensions and need Node] → documented; out of scope.

## Migration Plan

Non-breaking. Existing `pi-acp` rows keep running pi. To use PiG: install PiG, upgrade pi-acp to a release with the bridge, add an agent row `pi-acp --runtime pig` (offered by the known runtimes catalog), and log in to a provider in PiG's agent directory. Rollback: remove the row; nothing else changes.

## Open Questions

None blocking. The Go port of pi-claude-code is a separate change (brainstorm Key Decision 5).
