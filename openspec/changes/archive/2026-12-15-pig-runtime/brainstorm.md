## Design Summary

**Intent.** Let the worker pool run PiG (the Go port of pi) with the same guarantees as pi: livespec MCP tools, read-only roles, skills, usage, steering and resume. The owner wants PiG because it is a light, single Go binary. A PiG session that still needs Node is no better than running pi, so a pool session on PiG must not need Node for anything livespec ships.

**Spike result (PiG 0.9.5, darwin-arm64, 2026-12-15).** `pig --mode rpc` speaks Pi 1.8.0's RPC protocol and is compatible with what `crates/pi-acp` uses:

| Area | Result |
|---|---|
| Flags `--mode rpc`, `--session-id`, `--name`, `--tools`, `--exclude-tools`, `--skill`, `-e` | present, same meaning |
| `pig --version` | prints `1.9.0` (the Pi version it tracks), passes the pi >= 1.0.4 floor |
| Commands `prompt`, `steer`, `abort`, `get_state`, `get_session_stats`, `get_available_models`, `get_available_thinking_levels`, `set_model`; event `agent_settled` | same shapes; `steer` answers `disposition: "queued"` |
| Session-pool smoke test (`SMOKE_PI_*` with `PI_ACP_PI_BIN` set to `pig`): create, turn, resume, turn, usage, reviewer | passed in 3 of 4 runs; the first run saw zero usage after resume and did not reproduce |
| `crates/pi-acp/tests/real_pi.rs` (MCP tool call through the bridge, steer into a running turn) | passed |
| `--exclude-tools write,edit` | the model is not offered `write` or `edit` |
| `--skill <dir>` | the skill is loaded |

Two findings change the design:

1. **The MCP bridge is a TypeScript extension.** pi and PiG both have built-in MCP, but it reads servers only from `mcp.json`. Servers from ACP `session/new` reach a session only through an extension's `registerMcpServer`, which is all `crates/pi-acp/extension/pi-acp-bridge.ts` does. Under pi the TS bridge runs in pi's own runtime. Under PiG it starts a Node process: one measurement gave 266 MB for `pig` with the TS bridge against 168 MB for `pi`, and without Node `pig` exits at startup (`TypeScript extensions need Node.js 22.13 or newer`), which pi-acp reports only as a generic `-32005`.
2. **PiG's Go SDK has `RegisterMcpServer`.** A standalone Go extension with the same logic as the TS bridge, prebuilt into an 8.7 MB executable and loaded with `-e <path>`, loads with neither Node nor Go on `PATH`. A real model called the stub MCP tool through it. Measured once: `pig` about 105 MB plus the bridge about 10 MB, and no Node process. A Go extension loaded from source needs a Go toolchain on the host, so the bridge must be prebuilt.

PiG keeps its own agent directory (`~/.pig/agent`) unless `PIG_USE_PI_DIRS=1`. Sharing pi's directory also loads pi's TS extensions and brings Node back, so a Node-free PiG uses its own directory with only Go extensions installed.

**Goals.**
- `crates/pi-acp` launches `pig` or `pi`, chosen per agent row.
- With `pig`, the ACP MCP servers reach the session through a prebuilt Go bridge shipped with pi-acp; no Node is needed for anything livespec ships.
- `session-pool` selects a `pig` profile from that launch, with pi's tool policy (`_meta.piAcp.excludeTools`) and skill delivery.
- An agent row pointing at the upstream `pig-acp` keeps the `default` profile.
- Opt-in PiG smoke test, skipped when the binary is absent, run with no Node on `PATH`; profile unit tests.

**Non-goals.** A separate Rust adapter for PiG; changes to the upstream `pig-acp`; codex-acp, agy and Gemini CLI (#176); `pig --listen` (one server for many sessions); porting user extensions such as pi-claude-code (follow-up, below); managing the PiG agent directory or its logins.

**Anti-goals.** A PiG pool session that needs Node for livespec's own pieces; pi-acp carrying provider code or another project's billing risk.

**Existing requirements involved.**
- `pi-acp` › Initialize and pi discovery: discovery by `PI_ACP_PI_BIN`, `PATH`, well-known directories, version >= 1.0.4. Extended: the runtime argument selects which binary is discovered; the floor and error codes stay.
- `pi-acp` › One pi process per session: changed to "one runtime process" (`pi` or `pig`), same arguments.
- `pi-acp` › MCP servers from the client: changed so the bridge is the TS extension for `pi` and the prebuilt Go bridge for `pig`.
- `pi-acp` › Adapter binary and stdio transport: `pi-acp` accepts no arguments today; it gains `--runtime <pi|pig>`.
- `pi-acp` › Release binaries: the release archive also carries the Go bridge.
- `session-pool` › Agent profile selection and Agent profile contents: a new `pig` profile; the selection rule reads the runtime argument of `pi-acp`.
- `session-pool` › Agent smoke tests and Known agent runtimes: a `pig` smoke test and catalog entry.
- `session-pool` › MCP servers by agent capability and the read-only exclusion (`launch-decision.ts`): already meet the last two acceptance criteria; this change adds regression tests for an upstream `pig-acp` row and does not alter them.

## Alternatives Considered

### Alternative A: Keep the TS bridge under PiG, require Node
- **Approach**: `pi-acp --runtime pig` passes the existing `pi-acp-bridge.ts`; the daemon host must have Node >= 22.13, checked at `initialize`.
- **Pros**: no new language or build in the repo; smallest change.
- **Cons**: every PiG session starts a Node process; measured heavier and slower than pi.
- **Why not chosen**: defeats the reason for PiG; the owner would rather run pi.

### Alternative B: Per-session agent directory with a generated `mcp.json`
- **Approach**: pi-acp creates a temporary PiG agent directory per session, writes the ACP servers into its `mcp.json` and symlinks auth, models, settings and sessions to the real directory.
- **Pros**: no bridge and no Go build; uses PiG's built-in MCP directly.
- **Cons**: couples pi-acp to PiG's directory layout; puts MCP secrets in a temporary file; resume and logins depend on symlinks staying right.
- **Why not chosen**: more fragile than a 30-line bridge on a documented SDK call.

### Alternative C: Write `.pig/mcp.json` into the worktree and run with `--approve`
- **Approach**: project-level MCP config in the session's worktree.
- **Pros**: simplest.
- **Cons**: dirties the agent's worktree (git diff, commits), puts secrets in it, and `--approve` trusts every project-local file.
- **Why not chosen**: unsafe.

### Alternative D: Runtime choice by environment variable or a separate command
- **Approach**: `PI_ACP_RUNTIME=pig`, or a second binary name such as `pi-acp-pig`.
- **Pros**: env keeps argv parsing unchanged; a separate name keeps the profile rule unchanged.
- **Cons**: agent rows carry no environment, so the pool could not pick the `pig` profile from env; a second name means another binary or symlink to ship and is easily confused with upstream `pig-acp`.
- **Why not chosen**: the pool and the adapter must read the choice from the same place, the agent row's command and arguments.

## Agreed Approach

`pi-acp --runtime pig` launches `pig --mode rpc` with the same arguments as pi, and passes a prebuilt Go MCP bridge instead of the TS one (chosen by the owner on 2026-12-15 over Alternatives A to D). The bridge is a small standalone Go extension kept in this repo, built for the four release targets and shipped in the pi-acp archive. The `pig` profile is pi's profile with its own launch. It works because PiG's RPC is compatible (spike above), and it keeps the reason for PiG: no Node in a pool session for livespec's own pieces.

## Key Decisions

1. **Path**: no separate Rust adapter; the spike shows `pig --mode rpc` is compatible (owner, 2026-12-15).
2. **Runtime choice**: an argument, `pi-acp --runtime <pi|pig>`, default `pi`. The `pig` profile is selected when the command is `pi-acp` and its arguments hold `--runtime pig`. `PI_ACP_PI_BIN` still overrides the executable path (owner).
3. **Node**: not needed for the MCP bridge under PiG. The TS bridge stays for pi; PiG gets a prebuilt Go bridge using the Go SDK's `RegisterMcpServer`, shipped with pi-acp (owner). This replaces the issue's note that "PiG needs Node for the MCP bridge"; scope and acceptance criteria are unchanged.
4. **Extensions are split by responsibility**: the MCP bridge is one extension owned by pi-acp. A provider such as pi-claude-code is a separate extension with its own lifecycle, never merged into the bridge (owner).
5. **pi-claude-code**: ported to Go as a separate change after `pig-runtime`, reusing the Go module and CI this change sets up (owner). Out of scope here.
6. **Agent directory**: pi-acp does not manage PiG's agent directory. The README says that a Node-free PiG uses its own `~/.pig/agent` with only Go extensions, and that TS extensions (including those under `PIG_USE_PI_DIRS=1`) need Node >= 22.13 (my call, recorded for review).
7. **Upstream `pig-acp`**: keeps the `default` profile, so it is left out of read-only roles with a launch warning naming it, and gets HTTP MCP servers only if it advertises `mcpCapabilities.http`. Both rules exist already; this change adds regression tests (from the issue).

## Open Questions

- Follow-up change for the Go port of pi-claude-code (MIT): issue not yet opened; to open after this change is planned.
- Lowest supported `pig` version for the Go bridge built against the PiG 0.9.5 SDK; settled in design, checked by the smoke test.
- The single smoke run with zero usage after resume did not reproduce; the PiG smoke test watches for it.
