## Design Summary

**What and why.** `pi-acp` is the Rust adapter that lets the livespec workbench drive pi as an
ACP agent (D10). The session pool starts one adapter process per worker agent; the adapter starts
one `pi --mode rpc` per ACP session and translates between ACP v1 and pi's JSONL RPC. It is a
rewrite of `naicoi92/buzz-pi-acp`. That code targets Buzz; this one targets livespec sessions,
which have no person in front of them and run with the tools of their role.

**Source.** GitHub issue ttdua/livespec#37 settles the scope, the out-of-scope items, the approved
decisions and the acceptance criteria. Design references: `20-agents.md` (The workbench model;
Effort changes inside a session), `30-platform.md` (2b. Tools and MCP servers the runtime brings;
3. No tool may need a UI; Delivery without manual installation), and buzz-pi-acp ADR 0002, 0004
and 0005.

**Living specs.** `openspec/specs/` is empty, so there is no specified requirement to alter. This
change creates the `pi-acp` capability.

**Goals (from the issue)**

- One pi process per ACP session; `session/new`, `session/resume` (load) and `session/close`; the
  adapter respawns and resumes after a pi crash.
- It streams message chunks, thoughts, and tool calls with structured diffs.
- `mcpServers` from `session/new` reach pi through a small pi extension bundled with the adapter.
  The extension calls `pi.registerMcpServer` and replaces buzz-pi-acp's `pi-acp-mcp` package.
- A per-session tool allowlist and skill paths arrive in `_meta`; the adapter maps them to pi's
  `--tools` and `--skill`. Added at the brainstorm gate: an optional exclude list, mapped to
  pi's `--exclude-tools`.
- Config options `model` (`provider/id`) and `thinkingLevel` (category `thought_level`). A
  thinking change sent between steps applies without a restart.
- Usage per turn (tokens, cache read and write) is reported to the client.
- Every `extension_ui_request` is cancelled at once and reported as a warning.
- Release binaries for macOS (arm64, x64) and Linux (x64, arm64, static).

**Non-goals:** ACP v2, Windows, and any livespec domain code. The adapter knows nothing about
roles, changes or projects: it only applies what the client passes per session.

**Anti-goals** (failures even if everything technically works)

- A turn that hangs waiting for a dialog.
- A tool outside the allowlist that is still offered to the model.
- A required manual install step beyond pi itself, such as a separate `pi install` for MCP.
- An effort change that restarts the session and loses its prompt cache (D27).

**Constraints**

- **pi ≥ 1.0.4, every later 1.x release** (user note at the brainstorm gate). Native MCP and
  `pi.registerMcpServer` have existed since 0.99.0. 1.0.4 fixed `--tools` dropping MCP tools
  and added `*` patterns to `--tools` and `--exclude-tools`. The adapter uses pi's own flags as
  documented and does not work around the bugs of releases before 1.0.4. When pi is older,
  `initialize` fails with an actionable error that names the minimum version.
- macOS and Linux.
- The public repository is written in English.
- Tests are hermetic: a fake pi binary replays JSONL fixtures, with no network and no real pi.
- The livespec MCP server is streamable HTTP on `127.0.0.1`, so HTTP MCP servers must cross into
  pi. buzz-pi-acp crossed stdio servers only.

**Context from other changes**

- `repo-scaffold` (#2, also wave 0) creates the Bun workspace (`apps/web`, `packages/*`) and the
  `bun run check` CI in parallel with this change.
- The `domain-contracts` ports are TypeScript ports on the client side. The adapter speaks only
  ACP over stdio, so it needs none of them, and no in-memory fake is involved.

## Alternatives Considered

### Alternative A: Port buzz-pi-acp as-is (separate `pi-acp-mcp` package, stdio-only bridge)
- **Approach**: Copy the crate and keep the env-var contract and the separately installed MCP
  bridge package.
- **Pros**: The least new code, and the code is proven.
- **Cons**: It needs a manual `pi install`. HTTP MCP servers (the livespec MCP server) are
  skipped. Its own MCP client duplicates what pi 1.8 now ships.
- **Why not chosen**: The issue requires a bundled extension, and livespec's own tools arrive over
  HTTP.

### Alternative B: Separate repository for the adapter
- **Approach**: A new `ttdua/pi-acp` repository with its own release cadence.
- **Pros**: Independent tags, and it can be reused outside livespec.
- **Cons**: The change artifacts, verify and PR would span two repositories, and the app would
  have to download the binary.
- **Why not chosen**: The user chose the in-repo location (the open question of the issue).

### Alternative C: Rewrite into `crates/pi-acp` with a Cargo workspace at the root (chosen)
- See Agreed Approach.

## Agreed Approach

Alternative C. A fresh Rust crate `crates/pi-acp` in this repository, under a root Cargo
workspace next to the Bun workspace. It keeps buzz-pi-acp's proven shape: one pi process per
session, crash respawn and resume, config options, auto-cancelled UI, and fake-pi fixture tests.
It drops the Buzz-specific parts, embeds the MCP extension in the binary, and adds the livespec
needs: HTTP MCP servers, the per-session tool allowlist and skills, usage, and UI warnings as
client-visible notifications.

Why it won: one repository keeps the change, its verification and its PR together, as the
workbench's one-worktree-per-change model assumes. The app can later package the binary from the
same repository. The cost, a second toolchain and its own CI and release workflows, is accepted.

## Key Decisions

- **Repository location (open question, decided by the user):** `crates/pi-acp` in this
  repository, under a root `Cargo.toml` workspace. The adapter gets its own CI workflow (path
  filtered) and a release workflow on its own tag prefix, separate from the app's releases.
- **Supported pi range (user decision at the brainstorm gate):** pi ≥ 1.0.4, using the standard
  documented flags. Releases before 1.0.4 are refused, and their bugs are not worked around.
- **Tool exclusion next to the allowlist (user decision at the brainstorm gate):** `_meta` may
  carry an allowlist, an exclude list, both, or neither. The allowlist fits narrow roles
  (reviewer, verifier, scout); the exclude list fits sessions that keep the agent's defaults and
  the runtime's tools minus the ones a user denied (`30-platform.md` §2b, deny per project or
  role). An entry in both lists is excluded. The adapter always excludes pi's known
  interactive tools, so a session without an allowlist is still not offered a tool that needs a
  UI (§3). This adds to the issue's allowlist criterion and does not replace it.
- **Settled by the issue (recorded, not reopened):** the scope, out of scope, acceptance criteria,
  one process per session, the bundled `registerMcpServer` extension, `_meta`-based tools and
  skills, the `model`/`thinkingLevel` config options, the UI auto-cancel with a warning, and the
  four release targets.
- **Adapter's call, stated for the record:** Buzz-specific behaviour (inherited Buzz credentials,
  Buzz env names) is dropped. Technical choices (`_meta` key names, the env and flag names, how the
  extension is shipped, the warning channel, the allowlist and MCP rule, the crate and module
  layout) belong to `design.md`.

## Open Questions

- None for the user. The remaining details are the builder's and are settled in `design.md`.
