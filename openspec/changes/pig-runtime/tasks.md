## 1. Go MCP bridge module

Blocked by: none

- [x] 1.1 Create `crates/pi-acp/pig-bridge/` (`go.mod` module `github.com/ttdua/livespec/crates/pi-acp/pig-bridge`, `go 1.26`, require `github.com/Pi-in-Go/PiG/extensions/sdk v0.9.5`, committed `go.sum`) with a failing `servers_test.go` for the server-file reader: valid list, malformed JSON, malformed entry, missing file, file deleted after read (spec pi-acp › PiG MCP server file › Server file removed after loading)
- [x] 1.2 Implement `main.go`: read `PI_ACP_MCP_SERVERS_FILE`, delete the file, register each entry with `RegisterMcpServer`, report bad input on stderr, `sdk.New("pi-acp-pig-bridge")`, `Run()` (design D3); keep the reader a pure function so the tests need no PiG
- [x] 1.3 `gofmt -l`, `go vet ./...`, `go test ./...` pass; `CGO_ENABLED=0 go build -trimpath` succeeds for darwin/arm64, darwin/amd64, linux/amd64, linux/arm64

## 2. pi-acp runtime selection and discovery

Blocked by: none

- [x] 2.1 Failing tests: argument parsing in `crates/pi-acp/src/main.rs` (`--runtime pig`, `--runtime=pig`, default `pi`, missing value, unknown value exit 2), and `tests/initialize.rs` cases for PiG found through `PI_ACP_PIG_BIN`, PiG missing (`-32001` naming `pig` and `PI_ACP_PIG_BIN`, even when `PI_ACP_PI_BIN` is valid), PiG too old (`-32004` naming `pig`) (spec pi-acp › Runtime selection; › Initialize and pi discovery)
- [x] 2.2 Add a `Runtime` enum (new `src/runtime_kind.rs` or inside `discovery.rs`) holding binary name, bin and candidate variables, well-known directories, display name and install hint; thread it from `main.rs` through `Adapter::new` and `discovery::resolve_*`; update `help_text()` and the README discovery section (design D1, D2)
- [x] 2.3 Use the runtime's display name in runtime errors (`src/runtime.rs` `the pi process closed …`) and add `tests/session_launch.rs` case "PiG exits at startup" with a fake that exits at once (spec pi-acp › Runtime selection › PiG exits at startup)
- [x] 2.4 `tests/session_launch.rs`: `--runtime pig` spawns the fake runtime (the `fake-pi` binary reached through `PI_ACP_PIG_BIN`) with `--mode rpc`, `--session-id`, and `--exclude-tools edit,write,ask_user_question` without `-e` (spec pi-acp › Runtime selection › PiG runtime; › PiG reviewer has no write tools on the wire)

## 3. pi-acp Go bridge delivery

Blocked by: 2

- [x] 3.1 Failing unit tests in `src/launch.rs` and `src/session.rs`: under `pig` with MCP servers the argv carries `-e <bridge>` and no `.ts`, the env sets `PI_ACP_MCP_SERVERS_FILE` and removes `PI_ACP_MCP_SERVERS`; without servers neither is set and the bridge is not looked up; under `pi` nothing changes (spec pi-acp › Go MCP bridge for PiG; › MCP servers from the client › No servers declared)
- [x] 3.2 Implement bridge lookup (`PI_ACP_PIG_BRIDGE`, else `current_exe()` directory) and server-file writing (fresh 0700 directory under the cache root, 0600 file) in `src/mcp_bridge.rs`; split `SpawnSpec.bridge_path` into a bridge kind (`Ts(path)` / `Go { exe, servers_file }`) so `restore_bridge` only rewrites the TS file (design D3)
- [x] 3.3 Delete the server file and its directory when the spawn or the post-spawn setup RPCs fail or the session closes (`src/session.rs` `close`, `src/agent.rs` error paths); write a fresh file on `respawn` after a crash and remove the old one (`tests/crash_resume.rs`)
- [x] 3.4 Black-box tests in `tests/session_launch.rs` (and `tests/session_lifecycle.rs` for resume): bridge override, bridge missing on `session/new` and `session/resume` (`-32005`, no spawn), server file mode 0600 recorded by the fake, file gone after a failed start, server file unwritable (`-32005`) (spec pi-acp › Go MCP bridge for PiG; › PiG MCP server file)
- [x] 3.5 Add an ignored real-PiG test to `tests/real_pi.rs` (or `tests/real_pig.rs`), run only with `PI_ACP_REAL_PIG=1`: stub stdio MCP server, `PATH` without `node`, `PI_ACP_PIG_BIN` and `PI_ACP_PIG_BRIDGE` set, the stub receives `tools/call` (spec pi-acp › Go MCP bridge for PiG › Real PiG calls an MCP tool without Node)
- [x] 3.6 README: `--runtime`, `PI_ACP_PIG_BIN`, `PI_ACP_PIG_CANDIDATES`, `PI_ACP_PIG_BRIDGE`, PiG >= 0.9.5, PiG's own agent directory for a Node-free setup, TS user extensions need Node >= 22.13 (design D7, brainstorm Key Decision 6)

## 4. CI and release for the Go bridge

Blocked by: 1

- [x] 4.1 `.github/workflows/ci.yml`: add a `go` path filter (`crates/pi-acp/pig-bridge/**`, `.github/**`), a `go` job (`actions/setup-go` pinned by SHA with `go-version-file`, `gofmt -l` empty, `go vet ./...`, `go test ./...`), and add it to `ci-ok` needs (design D4)
- [x] 4.2 `.github/workflows/pi-acp-release.yml`: per target, build `pi-acp-pig-bridge` with matching `GOOS`/`GOARCH`, `CGO_ENABLED=0`, `-trimpath`; copy it into the archive next to `pi-acp`; for Linux targets check with `file` that it is statically linked (spec pi-acp › Release binaries)
- [x] 4.3 TDD in `tests/repo/ci.test.ts`: first add a failing test "go job runs gofmt, vet and tests" (like "rust job runs fmt, clippy and tests") and one that the release build packs `pi-acp-pig-bridge`; the existing "ci gates are independent parallel jobs", "ci-ok needs every other job" and "all third-party actions are pinned" tests must pass with the new job; run `bun test tests/repo/ci.test.ts`

## 5. Session-pool `pig` profile and catalog

Blocked by: none

- [x] 5.1 Failing tests in `packages/session-pool/src/domain/profiles.test.ts`: selection for `pi-acp` with `["--runtime","pig"]` and `["--runtime=pig"]` → `pig`, `pig-acp` → `default`; `pig` profile values; `pig` builds the same `sessionMeta` as `pi`; `runtimes.test.ts` catalog order `pi`, `pig`, `opencode`, `claude` and each runtime selects its own profile (spec session-pool › Agent profile selection; › Agent profile contents; › Known agent runtimes)
- [x] 5.2 Implement in `domain/profiles.ts`: `ProfileName` gains `"pig"`, one builder for the `pi`/`pig` profiles, runtime read from `pi-acp` arguments, explicit `ORDERED_PROFILES` list (design D5)
- [x] 5.3 Read-only wire test: a `pig` `reviewer` session sends `_meta.piAcp.excludeTools` `["edit","write"]` (extend the existing pi case in the adapter or assembly tests) (spec session-pool › Read-only enforcement per agent › pig reviewer excludes write tools)
- [x] 5.4 Regression tests for upstream `pig-acp`: `server/launch-decision` test leaves it out for `reviewer` and `server/launch` records `agent <id> cannot run read-only roles`; `acp` adapter test with a fake agent without `mcpCapabilities.http` drops the HTTP server and emits a warning naming it (spec session-pool › Upstream pig-acp runs on the default profile)
- [x] 5.5 Check every consumer of `ProfileName` and `knownRuntimes()` (web settings, model-pools) still type-checks and shows the new entry; `bun run typecheck`

## 6. PiG smoke test and end-to-end check

Blocked by: 3, 5

- [ ] 6.1 `packages/session-pool/src/acp/smoke/support.ts`: `SmokeName` gains `"PIG"`; a helper that returns `PATH` without directories holding `node`; `support.test.ts` covers the skip reason for `SMOKE_PIG_COMMAND` (spec session-pool › Agent smoke tests › PiG smoke test without PiG)
- [ ] 6.2 `agents.smoke.test.ts`: the `PIG` case uses the `pig` profile, the Node-free `PATH`, `PI_ACP_PIG_BIN` resolved beforehand, a stub stdio MCP server on the first session and a prompt to call its tool, and checks the stub log, usage on both turns and the reviewer leaving no file (spec session-pool › Agent smoke tests; design D6)
- [ ] 6.3 `packages/session-pool/README.md` and root `AGENTS.md` smoke line: `PIG` in `SMOKE_<AGENT>_*`, build `pi-acp` and the bridge first, PiG agent directory with a non-TS provider
- [ ] 6.4 Run `bun run check`, `cargo test --workspace`, `go test ./...`; then run the PiG smoke test and `PI_ACP_REAL_PIG=1` test against a real PiG 0.9.5 and record the outcome (pass, or the reason they could not run) in the apply receipt
