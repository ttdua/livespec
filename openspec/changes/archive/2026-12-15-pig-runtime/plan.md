# PiG runtime Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/pi-acp/spec.md`, `specs/session-pool/spec.md`) and `design.md` (decisions D1–D7).

**Goal:** Let the worker pool run PiG through `pi-acp --runtime pig`, with MCP servers delivered by a prebuilt Go bridge so a PiG session needs no Node.

**Architecture:** `pi-acp` gains a `Runtime` value (`Pi` | `Pig`) chosen by argv. It drives discovery, error wording and the MCP bridge kind; everything else in the adapter is shared. A standalone Go extension `pi-acp-pig-bridge` reads a 0600 server file and calls the PiG SDK's `RegisterMcpServer`. It is built in CI and shipped in the pi-acp archive. Session-pool adds a `pig` profile, built by the same builder as `pi` and selected from `pi-acp`'s `--runtime` argument.

**Tech Stack:** Rust (tokio, serde_json) in `crates/pi-acp`; Go 1.26 with `github.com/Pi-in-Go/PiG/extensions/sdk v0.9.5`; TypeScript with Bun in `packages/session-pool`; GitHub Actions.

## Global Constraints

- Version floor for both runtimes: `--version` >= `1.0.4` (`MIN_PI_VERSION`); PiG >= 0.9.5 documented, not probed (D7).
- Error codes: `-32001` missing or invalid executable, `-32004` too old or unreadable, `-32005` runtime or delivery failure, `-32602` invalid input; unknown argv exits 2.
- `agentInfo.name` stays `"pi-acp"` for both runtimes.
- The Go SDK is pinned to `v0.9.5`; the Go bridge is built with `CGO_ENABLED=0 go build -trimpath`.
- Exact versions only (`bun add -E`); Bun only for TS; code, docs and commits in English; TDD.
- Lint is strict in production code: no new suppressions without an owner-approved `lint/exceptions.json` entry.
- Third-party actions are pinned to a full commit SHA (`tests/repo/ci.test.ts`).
- Rust tests stay hermetic: no network, no real pi or PiG, no Go toolchain (`Hermetic tests`).

## Review Focus

1. A server file left on disk with MCP secrets after a crash between write and bridge read → Task 3 tests `server_file_removed_when_pig_exits_before_bridge` (cleanup after a post-spawn setup RPC fails) and `pig_respawn_writes_fresh_server_file`. A file left by a SIGKILLed adapter is not cleaned; the README says so.
2. `PI_ACP_PI_BIN` set to pi while running `--runtime pig` silently launches pi → Task 2 test `pig_missing_ignores_pi_bin` pins that `PI_ACP_PI_BIN` is never read under `pig`.
3. An agent row `pi-acp --runtime=pig` (equals form) or `pi-acp --runtime pig --version`-like extra args → Task 5 selection tests cover the equals form; Task 2 argv tests cover the missing value and extra unknown args (exit 2).
4. A PiG session resumed after the adapter restarts must get MCP servers again (the server file was deleted on first load) → Task 3 test `pig_resume_writes_fresh_server_file`.
5. The bridge running under PiG with a server list holding a name PiG rejects (for example containing `.`) must not kill the session → Task 1 test `TestRegisterReportsRejectedEntry` checks the other entries still register and the error is on stderr.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `pi-acp` CLI | modified | `pi-acp [--version \| --help \| --runtime <pi\|pig> \| --runtime=<pi\|pig>]`; no args = `--runtime pi`; anything else exits 2 with help on stderr | yes |
| `PI_ACP_PIG_BIN` | new | env: absolute path of the `pig` executable; highest priority under `pig` | yes |
| `PI_ACP_PIG_CANDIDATES` | new | env: `:`-separated extra directories probed for `pig` after well-known ones | yes |
| `PI_ACP_PIG_BRIDGE` | new | env: absolute path of `pi-acp-pig-bridge`; default `<dir of current_exe>/pi-acp-pig-bridge` | yes |
| `PI_ACP_MCP_SERVERS_FILE` | new | env set by pi-acp on the `pig` process: path to a 0600 JSON file in a fresh 0700 dir under `<cache_root>/pig-mcp/`; content is the same `[{ "name": string, "config": object }]` array `serialize_env` produces today | no (pi-acp ↔ bridge) |
| `pi-acp-pig-bridge` executable | new | PiG standalone Go extension, `sdk.New("pi-acp-pig-bridge")`; reads and deletes `PI_ACP_MCP_SERVERS_FILE`, calls `RegisterMcpServer(name, config)` per entry | yes (shipped in release archive) |
| `Runtime` (Rust) | new | `pub enum Runtime { Pi, Pig }` with `fn parse(arg: &str) -> Option<Runtime>`, `fn binary(self) -> &'static str` (`"pi"`/`"pig"`), `fn bin_env(self) -> &'static str`, `fn candidates_env(self) -> &'static str`, `fn display(self) -> &'static str`, `fn install_hint(self) -> &'static str` | no |
| `discovery::resolve` | modified | `pub fn resolve(runtime: Runtime, get_env: impl Fn(&str) -> Option<String>) -> Result<PathBuf, DiscoveryError>` replaces `resolve_pi`; `DiscoveryError` variants carry `runtime: Runtime` | no |
| `Adapter::new` | modified | `pub fn new(runtime: Runtime, program: Result<PathBuf, DiscoveryError>) -> Self` | no |
| `SpawnSpec` (Rust) | modified | gains `pub runtime: Runtime` (Task 2, used by `PiRuntime` for `RuntimeError` wording); `bridge_path: Option<PathBuf>` becomes `pub bridge: Option<Bridge>` (Task 3) | no |
| `Bridge` (Rust) | new | `pub enum Bridge { Ts { path: PathBuf }, Go { exe: PathBuf, servers_file: ServersFile } }` | no |
| `ServersFile` (Rust) | new | `pub struct ServersFile { dir: PathBuf, path: PathBuf }`; `fn write(cache_root: &Path, session_id: &str, entries: &[BridgeEntry]) -> io::Result<ServersFile>` (dir `<cache_root>/pig-mcp/<session_id>-<pid>-<counter>`, no new crate); `fn remove(&self)` (idempotent) | no |
| `RuntimeError` message | modified | `"the {runtime} process closed while `{command}` was in flight: {detail}"`, `{runtime}` = `pi` or `pig`, taken from `SpawnSpec.runtime` | no |
| `ProfileName` (TS) | modified | `"pi" \| "pig" \| "opencode" \| "claude" \| "default"` | yes (package root export via `KnownRuntime.profile`) |
| `pig` profile (TS) | new | as `pi` but `name: "pig"`, `launch: { label: "PiG (pi-acp)", command: "pi-acp", args: ["--runtime", "pig"] }` | yes (via `knownRuntimes()`) |
| `SmokeName` (TS) | modified | `"PI" \| "PIG" \| "OPENCODE" \| "CLAUDE"`; env `SMOKE_PIG_COMMAND`, `SMOKE_PIG_MODEL` | no |
| `adapter()` smoke helper (TS) | modified | `adapter(agent: { command: string; args: string[] }, env: Record<string, string \| undefined> = process.env)` | no |
| `PI_ACP_REAL_PIG` | new | env `1` enables the ignored real-PiG Rust test | no |

---

## Task 1: Go MCP bridge module — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `crates/pi-acp/pig-bridge/go.mod`, `crates/pi-acp/pig-bridge/go.sum` (committed), `crates/pi-acp/pig-bridge/main.go`, `crates/pi-acp/pig-bridge/servers.go`, `crates/pi-acp/pig-bridge/servers_test.go` (tasks.md 1.1 says `main_test.go`; the tests live next to the code they test)
- Modify: `.gitignore` (ignore `crates/pi-acp/pig-bridge/pi-acp-pig-bridge`)

**Interfaces:**
- Produces: `func readServers(path string) ([]entry, error)` (reads then removes the file; missing path → error); `func registerAll(entries []entry, register func(string, sdk.McpServerConfig) error, stderr io.Writer)`; `type entry struct { Name string `json:"name"`; Config json.RawMessage `json:"config"` }`, with the config decoded per entry so one bad entry does not drop the others.

- [ ] **Step 1:** `go mod init github.com/ttdua/livespec/crates/pi-acp/pig-bridge`, set `go 1.26`, `go get github.com/Pi-in-Go/PiG/extensions/sdk@v0.9.5`.
- [ ] **Step 2: failing tests** in `servers_test.go`:
  - `TestReadServersDeletesFile`: write `[{"name":"docs","config":{"command":"x","args":["a"]}}]` to a temp file; `readServers` returns one entry named `docs`; `os.Stat(path)` is `ErrNotExist`.
  - `TestReadServersMalformedJSON`: content `not json` returns an error, and the file is still deleted.
  - `TestReadServersMissingFile`: an error.
  - `TestRegisterAllSkipsMalformedEntry`: entries `docs` (valid) and `bad` (`config: 5`); the fake register is called once with `docs`; stderr contains `pi-acp-bridge: bad`.
  - `TestRegisterReportsRejectedEntry`: the fake register returns an error for `a.b`; `c` is still registered; stderr names `a.b`.
- [ ] **Step 3:** run `go test ./...` in `crates/pi-acp/pig-bridge`. Expected: FAIL (undefined `readServers`).
- [ ] **Step 4:** implement `servers.go` (both functions) and `main.go`: `ext := sdk.New("pi-acp-pig-bridge")`. If `PI_ACP_MCP_SERVERS_FILE` is set, run `readServers`, then `registerAll(entries, ext.RegisterMcpServer, os.Stderr)`; a read error goes to stderr with the `pi-acp-bridge:` prefix. Then `ext.Run()`, and on error print it to stderr and `os.Exit(1)`.
- [ ] **Step 5:** `gofmt -l .` prints nothing; `go vet ./...` is clean; `go test ./...` passes.
- [ ] **Step 6:** `go build -trimpath -o pi-acp-pig-bridge .` (the output name must equal the registered name, or PiG refuses it with `register:name_mismatch`); `for t in darwin/arm64 darwin/amd64 linux/amd64 linux/arm64; do CGO_ENABLED=0 GOOS=${t%/*} GOARCH=${t#*/} go build -trimpath -o /dev/null .; done` exits 0.
- [ ] **Step 7:** commit `feat(pi-acp): add Go MCP bridge for PiG`.

---

## Task 2: pi-acp runtime selection and discovery — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `crates/pi-acp/src/runtime_kind.rs`
- Modify: `crates/pi-acp/src/main.rs`, `crates/pi-acp/src/discovery.rs`, `crates/pi-acp/src/agent.rs`, `crates/pi-acp/src/transport.rs` (7 `Adapter::new(Err(DiscoveryError::NotFound))` test sites), `crates/pi-acp/src/launch.rs` (`SpawnSpec.runtime`), `crates/pi-acp/src/runtime.rs`, `crates/pi-acp/src/steering.rs` and `crates/pi-acp/src/session.rs` (`SpawnSpec` literals), `crates/pi-acp/tests/common/mod.rs` (`AdapterProcess::spawn_with_args(args, extra_env)`), `crates/pi-acp/tests/initialize.rs`, `crates/pi-acp/tests/session_launch.rs`, `crates/pi-acp/tests/stdio_transport.rs`, `crates/pi-acp/README.md` (discovery section)

**Interfaces:**
- Produces: the contracts `Runtime`, `discovery::resolve`, `Adapter::new`, the `RuntimeError` message and the `pi-acp` CLI.
- `Runtime::Pig` values: binary `pig`, `PI_ACP_PIG_BIN`, `PI_ACP_PIG_CANDIDATES`, well-known `$HOME/.local/bin`, then system dirs `/opt/homebrew/bin`, `/usr/local/bin` (honouring `PI_ACP_TEST_NO_SYSTEM_DIRS`), install hint `Install PiG from https://pi-in-go.dev`.
- `Runtime::Pi`: today's values, unchanged.

- [ ] **Step 1: failing unit tests** in `runtime_kind.rs`: `parse("pi") == Some(Pi)`, `parse("pig") == Some(Pig)`, `parse("node") == None`.
- [ ] **Step 2: failing unit tests** in `main.rs` for a pure `fn parse_args(args: &[String]) -> Result<Command, ()>` with `enum Command { Version, Help, Serve(Runtime) }`:
  - `[]` → `Serve(Pi)`
  - `["--runtime","pig"]` and `["--runtime=pig"]` → `Serve(Pig)`
  - `["--runtime"]`, `["--runtime","node"]` and `["--runtime","pig","--x"]` → `Err`
- [ ] **Step 3: failing unit tests** in `discovery.rs`:
  - `resolve(Pig, env with PI_ACP_PIG_BIN=<exe>)` returns it.
  - `pig_missing_ignores_pi_bin`: `resolve(Pig, env with only PI_ACP_PI_BIN valid)` is `NotFound { runtime: Pig }`, and its message contains `pig` and `PI_ACP_PIG_BIN`.
  - `TooOld { runtime: Pig, .. }` message names `pig` and `1.0.4`.
  - The existing `pi` tests stay unchanged.
- [ ] **Step 4: failing black-box tests**:
  - `tests/initialize.rs` `pig_found_through_bin_env` spawns `pi-acp --runtime pig` with `PI_ACP_PIG_BIN=<fake-pi>`; it expects the same capabilities and `agentInfo.name: "pi-acp"`.
  - `pig_missing_names_pig` expects `-32001`.
  - `pig_too_old` uses the fake configured to print `1.0.3` and expects `-32004` naming `pig`.
  - `tests/session_launch.rs` `pig_session_spawns_pig_with_same_argv`: `--mode rpc`, `--session-id`, `--exclude-tools edit,write,ask_user_question`, no `-e`.
  - `pig_exits_at_startup` uses the existing `FAKE_PI_FAIL_START_GATE`: the error frame is `-32005` with a message containing `pig process closed`.
  - `tests/stdio_transport.rs::unknown_runtime_exits_2` asserts that `pi-acp --runtime node` exits 2 with help on stderr.
- [ ] **Step 5:** `cargo test -p pi-acp`. Expected: the new tests FAIL to compile or fail.
- [ ] **Step 6:** implement `runtime_kind.rs`, `parse_args` and the `main` wiring. Then `discovery::resolve` (rename `resolve_pi`, with well-known locations per runtime and `DiscoveryError` carrying the runtime). Then `Adapter::new(runtime, …)`, `SpawnSpec.runtime` (argv unchanged; the program path already differs), and `RuntimeError::Closed` gaining `runtime`, read by `PiRuntime` from the spec. Update `help_text()` with the `--runtime` line and the PiG variables.
- [ ] **Step 7:** `cargo test -p pi-acp`, `cargo clippy -p pi-acp --all-targets -- -D warnings`, `cargo fmt --check` all pass.
- [ ] **Step 8:** README discovery section: add a PiG table (variables, order, version note "`pig --version` prints the Pi version PiG tracks").
- [ ] **Step 9:** commit `feat(pi-acp): select pi or pig with --runtime`.

---

## Task 3: pi-acp Go bridge delivery — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5, 3.6
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Modify: `crates/pi-acp/src/mcp_bridge.rs`, `crates/pi-acp/src/launch.rs`, `crates/pi-acp/src/session.rs`, `crates/pi-acp/src/agent.rs`, `crates/pi-acp/src/steering.rs` and `crates/pi-acp/src/runtime.rs` (`SpawnSpec` literals in tests), `crates/pi-acp/tests/crash_resume.rs`, `crates/pi-acp/src/bin/fake_pi.rs` (record the mode of the file named by `PI_ACP_MCP_SERVERS_FILE` and whether it exists), `crates/pi-acp/tests/session_launch.rs`, `crates/pi-acp/tests/session_lifecycle.rs`, `crates/pi-acp/tests/real_pi.rs`, `crates/pi-acp/README.md`

**Interfaces:**
- Consumes: `Runtime` and `discovery::resolve` from Task 2.
- Produces: the contracts `Bridge`, `ServersFile`, `PI_ACP_PIG_BRIDGE`, `PI_ACP_MCP_SERVERS_FILE` and `PI_ACP_REAL_PIG`.
- `fn locate_pig_bridge(get_env, current_exe: impl Fn() -> io::Result<PathBuf>) -> Result<PathBuf, AcpError>` in `mcp_bridge.rs` returns `-32005` with a message naming the path and `PI_ACP_PIG_BRIDGE`.
- `validate_open` gains a `runtime: Runtime` parameter.

- [ ] **Step 1: failing unit tests** in `launch.rs`:
  - A `Bridge::Go` spec has argv ending `-e <exe>` and env `set` holding `PI_ACP_MCP_SERVERS_FILE=<path>`, with `remove` holding `PI_ACP_MCP_SERVERS`.
  - A `Bridge::Ts` spec is unchanged from today.
  - `None` removes both variables.
- [ ] **Step 2: failing unit tests** in `mcp_bridge.rs`:
  - `ServersFile::write` creates a file of mode `0o600` in a directory of mode `0o700` under `<root>/pig-mcp/`, with content equal to `serialize_env(entries)`.
  - `remove()` deletes the file and the directory, and a second call is a no-op.
  - `locate_pig_bridge` prefers the env var, falls back to the `current_exe` directory, and errors when neither is an executable file.
- [ ] **Step 3: failing black-box tests** in `tests/session_launch.rs`. The adapter is spawned with `--runtime pig`, `PI_ACP_PIG_BIN=<fake-pi>`, `PI_ACP_PIG_BRIDGE=<fake-pi>` as a stand-in executable, and `XDG_CACHE_HOME` set to a temp dir (`AdapterProcess` clears the env, so `HOME` is unset). Check order in `validate_open`: bridge lookup first, then the server file.
  - `pig_mcp_session_passes_go_bridge`: argv has `-e <bridge>` and no `.ts`; the fake records that the env holds `PI_ACP_MCP_SERVERS_FILE`, that the file mode was `600`, and no `PI_ACP_MCP_SERVERS`.
  - `pig_bridge_override`
  - `pig_bridge_missing_new`: `PI_ACP_PIG_BRIDGE` points to a missing file; the result is `-32005` and the fake records no spawn.
  - `pig_without_mcp_needs_no_bridge`
  - `server_file_removed_when_pig_exits_before_bridge`: the fake exits at once; after the error frame the file named in the fake's recorded env does not exist.
  - `server_file_unwritable`: valid `PI_ACP_PIG_BRIDGE`, `XDG_CACHE_HOME` read-only; the result is `-32005` naming the path; skipped as root (`effective_uid_is_root`, as `unwritable_bridge_cache_fails_session`).
  - Extend `no_servers_strip_inherited_mcp_env` with a `--runtime pig` case whose adapter env also holds `PI_ACP_MCP_SERVERS_FILE`; the fake records neither variable and no `-e`.
- [ ] **Step 4: failing black-box tests** in `tests/session_lifecycle.rs` and `tests/crash_resume.rs`:
  - `pig_resume_bridge_missing` returns `-32005`.
  - `pig_resume_writes_fresh_server_file`: open, close, then resume with MCP; the second spawn records a new file path that existed at spawn.
  - `pig_close_removes_server_file`.
  - `pig_respawn_writes_fresh_server_file` (`crash_resume.rs`, `FAKE_PI_EXIT_GATE` pattern): after the crash respawn, the new spawn records a new existing file path and the old directory is gone.
- [ ] **Step 5:** `cargo test -p pi-acp`. Expected: FAIL.
- [ ] **Step 6:** implement `Bridge`, `ServersFile` and `locate_pig_bridge`. In `validate_open`, `Runtime::Pi` builds `Bridge::Ts` as today and `Runtime::Pig` builds `Bridge::Go`. The bridge is only built when `mcp` is non-empty.
- [ ] **Step 7:** wire the cleanup:
  - `Session::close`, the spawn error path and the post-spawn setup failure path (`config_options::refresh` and the other setup RPCs in `agent.rs`) call `ServersFile::remove`.
  - `respawn` writes a new `ServersFile` before spawning and removes the previous one.
  - `restore_bridge` handles only `Bridge::Ts`.
- [ ] **Step 8:** `cargo test -p pi-acp`, clippy and fmt pass.
- [ ] **Step 9:** add the ignored `real_pig_mcp_tool_without_node` test in `tests/real_pi.rs`. It is gated by `PI_ACP_REAL_PIG=1`, resolves `pig` from `PI_ACP_PIG_BIN` or `PATH`, takes the bridge from `PI_ACP_PIG_BRIDGE`, and filters `PATH` so no directory holds `node`. The stub MCP server is run by `bun`, resolved before filtering. It asserts that the stub log contains `tools/call` and that a `tool_call` titled `mcp__stub__echo` was streamed.
- [ ] **Step 10:** README: `--runtime`, the MCP section for PiG (Go bridge built with `go build -trimpath -o pi-acp-pig-bridge .`, server file, `PI_ACP_PIG_BRIDGE`, a file left behind only if the adapter is killed with SIGKILL), PiG >= 0.9.5, PiG's own agent directory for a Node-free setup, and that TS user extensions need Node >= 22.13.
- [ ] **Step 11:** commit `feat(pi-acp): deliver MCP servers to PiG through the Go bridge`.

---

## Task 4: CI and release for the Go bridge — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `.github/workflows/ci.yml`, `.github/workflows/pi-acp-release.yml`, `tests/repo/ci.test.ts`

**Interfaces:**
- Consumes: `crates/pi-acp/pig-bridge` module from Task 1 (`go.mod` holds the Go version).

- [ ] **Step 1: failing tests** in `tests/repo/ci.test.ts`:
  - `"go job runs gofmt, vet and tests"`: the `go` job's steps run `gofmt -l`, `go vet ./...` and `go test ./...` with `working-directory: crates/pi-acp/pig-bridge`, and `setup-go` uses `go-version-file: crates/pi-acp/pig-bridge/go.mod`.
  - `"release archives pack the Go bridge"`: the release text contains `pi-acp-pig-bridge`, `CGO_ENABLED=0` and `-trimpath`.
- [ ] **Step 2:** `bun test tests/repo/ci.test.ts`. Expected: the two new tests FAIL.
- [ ] **Step 3:** in `ci.yml`:
  - Add a `go` output to `changes` (filter `crates/pi-acp/pig-bridge/**` and `.github/**`).
  - Add a `go` job that `needs: changes`, runs `if` on the output, uses `actions/setup-go` pinned to a full SHA with `go-version-file` and `cache-dependency-path: crates/pi-acp/pig-bridge/go.sum`, and fails when `gofmt -l .` outputs anything.
  - Add `go` to `ci-ok.needs`.
- [ ] **Step 4:** in `pi-acp-release.yml`, in the build job:
  - Add `setup-go`.
  - Map the matrix target to `GOOS`/`GOARCH` with a `case`.
  - Build `pi-acp-pig-bridge`, copy it into `$dist/`, and on Linux targets fail unless `file` reports `statically linked`.
- [ ] **Step 5:** `bun test tests/repo/ci.test.ts` passes, including the pinning, independent-jobs and `ci-ok` tests.
- [ ] **Step 6:** commit `ci(pi-acp): build, test and release the Go bridge`.

---

## Task 5: Session-pool `pig` profile and catalog — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/domain/profiles.ts`, `packages/session-pool/src/domain/profiles.test.ts`, `packages/session-pool/src/domain/runtimes.test.ts`, `packages/session-pool/src/server/launch.test.ts` (new read-only cases), `packages/session-pool/src/acp/adapter.test.ts` (pig reviewer `excludeTools`; pig-acp HTTP skip), plus whichever existing test already pins the pi `excludeTools` and HTTP skip (`grep -rln "excludeTools\|mcpHttp" packages/session-pool/src --include=*.test.ts`) when a case fits better there

**Interfaces:**
- Produces: `ProfileName` with `"pig"`, the `pig` profile, and `knownRuntimes()` order `pi, pig, opencode, claude`.
- `profileFor` signature is unchanged.

- [ ] **Step 1: failing tests** in `profiles.test.ts`:
  - `profileFor({command:"pi-acp", args:["--runtime","pig"]}).name === "pig"`.
  - `args:["--runtime=pig"]` gives `"pig"`; `args:["--runtime","pi"]` and `[]` give `"pi"`; `command:"pig-acp"` gives `"default"`.
  - `pig` profile values: `reportedNames` `["pi-acp"]`, steering `ext`, usage `pi-meta`, delivery `flag`, readOnly `exclude`, launch `{label:"PiG (pi-acp)", command:"pi-acp", args:["--runtime","pig"]}`, `mode("reviewer")` undefined, `env("reviewer")` `{}`.
  - `pig.sessionMeta(r)` deep-equals `pi.sessionMeta(r)` for a reviewer request with `excludeTools: ["edit","write"]` and one skill path.
- [ ] **Step 2: failing tests** in `runtimes.test.ts`:
  - `knownRuntimes().map(r => r.profile)` equals `["pi","pig","opencode","claude"]`.
  - The `pig` entry equals `{profile:"pig", label:"PiG (pi-acp)", command:"pi-acp", args:["--runtime","pig"], skillDelivery:"flag"}`.
  - Every entry selects its own profile.
- [ ] **Step 3:** `bun test packages/session-pool/src/domain`. Expected: FAIL.
- [ ] **Step 4:** implement:
  - `const piFamily = (name: "pi" | "pig", launch: AgentLaunch): AgentProfile`.
  - `PI = piFamily("pi", …)` and `PIG = piFamily("pig", …)`.
  - `function piAcpRuntime(args): "pi" | "pig"` reads `--runtime <v>` or `--runtime=<v>`.
  - `profileFor` returns `PIG` when the program is `pi-acp` and the runtime is `pig`.
  - `ORDERED_PROFILES = [PI, PIG, OPENCODE, CLAUDE]`.
- [ ] **Step 5: regression tests** (they pin existing behaviour, so they may pass at once; they are not TDD-first):
  - A `pig` reviewer request to the fake ACP agent carries `_meta.piAcp.excludeTools` `["edit","write"]`.
  - In `server/launch.test.ts`: a `pig-acp` agent in the candidates of a `reviewer` launch is left out, and the session records `agent <id> cannot run read-only roles` (no such test exists today; add it).
  - A `pig-acp` session on a fake agent with `mcpHttp: false`, given a stdio `docs` and an HTTP `livespec`, sends only `docs` and emits a warning naming `livespec`.
- [ ] **Step 6:** `bun run typecheck` passes, and `grep -rn "ProfileName\|knownRuntimes" apps packages --include=*.ts --include=*.svelte | grep -v node_modules` consumers compile and render the new entry (no exhaustive `switch` left without `pig`).
- [ ] **Step 7:** `bun run lint`, then `bun test packages/session-pool` passes.
- [ ] **Step 8:** commit `feat(session-pool): add the pig profile`.

---

## Task 6: PiG smoke test and end-to-end check — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Normal
**Blocked by:** Task 3, Task 5

**Files:**
- Modify: `packages/session-pool/src/acp/smoke/support.ts`, `packages/session-pool/src/acp/smoke/support.test.ts`, `packages/session-pool/src/acp/smoke/agents.smoke.test.ts`, `packages/session-pool/README.md`, `AGENTS.md` (the `test:smoke` line)

**Interfaces:**
- Consumes: the `pig` profile (Task 5); `pi-acp --runtime pig` with the bridge next to it (Tasks 2–3).
- Produces: `export function pathWithoutNode(path: string): string` in `support.ts`, and `SmokeName` with `"PIG"`.

- [ ] **Step 1: failing tests** in `support.test.ts`:
  - `smokeAgent({}, "PIG")` returns `{ skip: "SMOKE_PIG_COMMAND is not set" }`.
  - `pathWithoutNode` drops a temp directory holding an executable `node` and keeps the others in order.
- [ ] **Step 2:** `bun test packages/session-pool/src/acp/smoke/support.test.ts`. Expected: FAIL.
- [ ] **Step 3:** implement `SmokeName` `"PIG"` and `pathWithoutNode`, which keeps the entries where `Bun.which("node", { PATH: dir })` is null.
- [ ] **Step 4:** in `agents.smoke.test.ts`, add `"PIG"` to `NAMES` and give `adapter()` an `env` parameter (contract `adapter()`). For `PIG`:
  - Resolve `pi-acp`, `pig` and `bun` to absolute paths with `Bun.which` before filtering `PATH`; the agent command is the absolute `pi-acp`.
  - The adapter env is `{...process.env, PATH: pathWithoutNode(process.env.PATH), PI_ACP_PIG_BIN: Bun.which("pig") ?? ""}`.
  - The first request adds a stdio MCP server `stub` (`bun` resolved before filtering, `crates/pi-acp/tests/support/stub_mcp_server.ts`, `STUB_LOG` in the temp dir), with the prompt `Call the echo tool with text "hi", then reply with the word ok.`
  - It asserts that the stub log contains `tools/call`, and keeps the usage, resume and reviewer checks.
- [ ] **Step 5:** `bun run test:smoke` with no `SMOKE_*` vars shows the `pig smoke` test skipped and the suite green.
- [ ] **Step 6:** README and `AGENTS.md`: `PIG` in the list; build `cargo build -p pi-acp` plus the bridge (`go build -trimpath -o pi-acp-pig-bridge .` in `crates/pi-acp/pig-bridge`, copied next to `target/debug/pi-acp` or pointed to by `PI_ACP_PIG_BRIDGE`); PiG's own agent directory with a provider that is not a TS extension.
- [ ] **Step 7:** `bun run check`, `cargo test --workspace` and `go test ./...` (in the bridge module) all pass.
- [ ] **Step 8:** with PiG 0.9.5 installed, run `SMOKE_PIG_COMMAND="pi-acp --runtime pig" SMOKE_PIG_MODEL=<model> bun run test:smoke` and `PI_ACP_REAL_PIG=1 PI_ACP_PIG_BRIDGE=<bridge> cargo test -p pi-acp --test real_pi -- --ignored real_pig`. Record pass/fail, model and PiG version, or the reason they could not run, in `apply.md`.
- [ ] **Step 9:** commit `test(session-pool): add the PiG smoke test`.

---

## Scenario → test

**pi-acp**
- Runtime selection / Default runtime → `tests/session_launch.rs::new_session_spawns_pi_with_rpc_and_session_id` (existing) + `main.rs` `parse_args([])`
- Runtime selection / PiG runtime → `tests/session_launch.rs::pig_session_spawns_pig_with_same_argv`
- Runtime selection / Unknown runtime → `main.rs` `parse_args` unit tests + `tests/stdio_transport.rs::unknown_runtime_exits_2`
- Runtime selection / PiG reviewer has no write tools on the wire → `tests/session_launch.rs::pig_session_spawns_pig_with_same_argv` (exclude list assertion)
- Runtime selection / PiG exits at startup → `tests/session_launch.rs::pig_exits_at_startup`
- Go MCP bridge for PiG / PiG session loads the Go bridge → `tests/session_launch.rs::pig_mcp_session_passes_go_bridge`
- Go MCP bridge for PiG / Bridge override → `tests/session_launch.rs::pig_bridge_override`
- Go MCP bridge for PiG / Bridge missing → `tests/session_launch.rs::pig_bridge_missing_new`
- Go MCP bridge for PiG / PiG resume with a missing bridge → `tests/session_lifecycle.rs::pig_resume_bridge_missing`
- Go MCP bridge for PiG / PiG session without MCP servers → `tests/session_launch.rs::pig_without_mcp_needs_no_bridge`
- Go MCP bridge for PiG / Real PiG calls an MCP tool without Node → `tests/real_pi.rs::real_pig_mcp_tool_without_node` (ignored, `PI_ACP_REAL_PIG=1`)
- PiG MCP server file / Server file removed after loading → `pig-bridge/servers_test.go::TestReadServersDeletesFile`, `TestRegisterAllSkipsMalformedEntry`
- PiG MCP server file / Server file removed when the bridge never reads it → `tests/session_launch.rs::server_file_removed_when_pig_exits_before_bridge`
- PiG MCP server file / Server file cannot be written → `tests/session_launch.rs::server_file_unwritable`
- Adapter binary and stdio transport / Version flag, Malformed frame, Clean exit on EOF → existing `tests/stdio_transport.rs`
- Initialize and pi discovery / Supported pi, Steering advertised, pi missing, pi too old, pi version unreadable → existing `tests/initialize.rs` and `discovery.rs` unit tests
- Initialize and pi discovery / Supported PiG → `tests/initialize.rs::pig_found_through_bin_env`
- Initialize and pi discovery / PiG missing → `tests/initialize.rs::pig_missing_names_pig` + `discovery.rs::pig_missing_ignores_pi_bin`
- Initialize and pi discovery / PiG too old → `tests/initialize.rs::pig_too_old`
- One pi process per session / New session spawns pi, Concurrent sessions are isolated, Relative cwd → existing `tests/session_launch.rs`
- MCP servers from the client / Stdio, HTTP, SSE rejected, Servers cannot be delivered, End-to-end MCP call with real pi → existing tests in `tests/session_launch.rs`, `tests/real_pi.rs`
- MCP servers from the client / No servers declared → `tests/session_launch.rs::no_servers_strip_inherited_mcp_env` extended with a `--runtime pig` case and `PI_ACP_MCP_SERVERS_FILE` (Task 3 Step 3)
- Release binaries / Tagged release → `tests/repo/ci.test.ts` "release archives pack the Go bridge" + release workflow `file` check
- Hermetic tests / Test suite without pi → CI `rust` job `cargo test --workspace`
- Hermetic tests / Bridge tests without PiG → CI `go` job `go test ./...`

**session-pool**
- Upstream pig-acp runs on the default profile / pig-acp is not offered for a reviewer → `server/launch.test.ts` pig-acp reviewer case (Task 5 Step 5)
- Upstream pig-acp runs on the default profile / pig-acp gets no HTTP MCP server → `acp/adapter.test.ts` pig-acp case with `mcpHttp: false` (Task 5 Step 5)
- Agent profile selection / Profiles by command → `profiles.test.ts` selection table
- Agent profile selection / Pool and adapter agree → existing test (unchanged)
- Agent profile contents / pig profile values → `profiles.test.ts` pig values + sessionMeta equality
- Agent profile contents / pi, opencode, Claude, default profile values, codex-acp holds Inputs → existing tests
- Read-only enforcement per agent / pi reviewer excludes write tools → existing test
- Read-only enforcement per agent / pig reviewer excludes write tools → Task 5 Step 5 adapter test
- Agent smoke tests / Smoke test without the agent → existing skip behaviour
- Agent smoke tests / PiG smoke test without PiG → `support.test.ts` `smokeAgent({}, "PIG")`
- Known agent runtimes / Default runtimes are listed, Each runtime selects its own profile → `runtimes.test.ts`
- Known agent runtimes / A launchable profile joins the catalog → existing test
