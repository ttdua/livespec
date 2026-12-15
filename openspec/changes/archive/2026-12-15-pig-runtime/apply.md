# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `pig-runtime`
**Iteration**: `1`
**Applied at**: `2026-12-15 17:31`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.pig-runtime`
- **Worktree branch**: `pig-runtime`
- **Feature branch**: `change/pig-runtime`
- **Base branch**: `main`

---

## Commits

- **Range**: `5ece35cc..ff206b38` (this receipt's commit follows)
- **Count**: `20` (including 4 lane merges)

---

## Tasks

- **Completed**: `25 of 25` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

All internal; no public contract changed.

- `discovery::check_version`: takes `(runtime, program)` so the too-old message names the runtime.
- `Runtime`: implements `Display` (`pi` / `pig`), used in error messages.
- `ValidatedOpen::into_spec`: takes `(runtime, program)` to fill `SpawnSpec.runtime`.
- `ValidatedOpen::discard`: added; removes the server file when the runtime check fails after validation.
- `ServersFile`: also exposes `path()` and `cache_root()`; the file is `servers.json` inside the per-session directory `<cache_root>/pig-mcp/<session_id>-<pid>-<counter>`.
- `RuntimeError::Spawn`, `Timeout`, `CommandFailed`: carry `runtime` like `Closed` (final-review fix), so PiG errors say `pig`; pi wording unchanged.
- `locate_pig_bridge`: also looks next to the canonicalized `pi-acp` path (symlinked installs), after the as-invoked directory; `PI_ACP_PIG_BRIDGE` keeps priority (final-review fix).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `pig-runtime--task-1` | `5ece35cc..9885005d` | Approved (minor `go.mod` indirect fixed) | `a7744536` |
| 2 | `pig-runtime--task-2` | `5ece35cc..6b899603` | Approved; one fix round added two spec-coverage tests | `31ae686a` |
| 3 | `sequential` | `076f571e..525b5c04` | Approved | n/a (on `pig-runtime`) |
| 4 | `pig-runtime--task-4` | `d514624f..0862e48e` | Approved (minor `case` fallthrough fixed) | `63a2bc5f` |
| 5 | `pig-runtime--task-5` | `5ece35cc..8e55e16e` | Approved | `d422ca4a` |
| 6 | `sequential` | `31dad13d..ce833063` | Approved | n/a (on `pig-runtime`) |
| final fix | `sequential` | `4b06f706..ff206b38` | Re-review approved | n/a |

---

## Evidence

- `cargo test -p pi-acp`: 259 pass, 0 fail; clippy `-D warnings` and fmt clean.
- `go test ./...` (crates/pi-acp/pig-bridge): 5 pass; gofmt and vet clean.
- `bun run check` passed (task 6); `tests/repo/ci.test.ts` 17 pass.
- Real PiG 0.9.5 (`pig --version` prints `1.9.0`, the Pi version it tracks), own agent dir `~/.pig/agent` with an OpenRouter key, model `openrouter/anthropic/claude-haiku-4.5`, no Node on `PATH`:
  - `PI_ACP_REAL_PIG=1 cargo test -p pi-acp --test real_pi real_pig -- --ignored`: pass (stub MCP `tools/call` through the Go bridge).
  - `SMOKE_PIG_COMMAND="<abs>/pi-acp --runtime pig" bun run test:smoke`: `pig smoke` pass (create, turn, resume on a new adapter, usage on both turns, reviewer leaves no file, stub MCP call).
- Environment note: the operator's `~/.pig/agent/settings.json` and `auth.json` were changed for these runs (OpenRouter key and default model); backups at `/tmp/pig-settings.bak` and `/tmp/pig-auth.bak`.

---

## Next step

Run `/opsx-verify`.
