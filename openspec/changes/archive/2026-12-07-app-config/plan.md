# app-config Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/app-config/spec.md`, `specs/app-daemon/spec.md`) and `design.md`.

**Goal:** Ship `@livespec/config`, a frozen typed `AppConfig` loaded once from argv > env > `<data dir>/config.toml` > defaults, plus an atomic `0600` config file store, and make the daemon depend on it only.

**Architecture:** One declarative field table (design D2) drives the argv, env and TOML readers, the merge and the store's validation. The loader is pure apart from one file read. `readProcessInput()` is the only place that touches `process.*`. The store splits into a pure text core (toml-patch) and an I/O shell that does temp file + fsync + chmod + rename. `runDaemon` receives `loadConfig` and no longer sees argv or env.

**Tech Stack:** Bun 1.4.5, TypeScript 6 (strict, `noUncheckedIndexedAccess`), `valibot` (exact pin), `@decimalturn/toml-patch` 3.3.5 (exact pin), `bun:test`, oxlint/oxfmt.

## Global Constraints

- Bun only (`bun add -E`, exact versions). Package license `"SEE LICENSE IN LICENSE.md"`. English code, comments and commits.
- TDD: each step writes the failing test first.
- Error line format: `<source>: <path> <reason>`, where `<path>` is the dotted **file** key (`telemetry.traces_sample_rate`), not the camelCase `AppConfig` key.
- Exit status 2 for `ConfigError`, 1 for other start-up errors.
- File mode `0600` after every accepted write. The data dir stays `0700` through the existing `ensureDataDir`.
- Defaults (spec "AppConfig value"): port unset, open `true`, browser `open` on darwin and `xdg-open` otherwise, database path `<dataDir>/livespec.db`, busy timeout `5000`, dsn unset, environment `production`, release unset, traces sample rate `1`, logs `true`, log level `info`.
- Coding standards: `coding-standards` and `ddd-standards`. Small single-purpose modules, no god functions.

## Review Focus

1. A whitespace-only env value such as `LIVESPEC_LOG_LEVEL=" "` must be reported as invalid, not silently treated as unset (only `""` counts as unset). Pinned in Task 1, `env.test.ts`.
2. In `config.toml`, a section given as a scalar (`log = "debug"`) or a key given the wrong TOML type (`port = "5000"`) must be a `config.toml:` issue, not a crash. Pinned in Task 1, `toml.test.ts`.
3. A repeated argv flag (`--port 1 --port 2`) behaves as `parseArgs` does (last wins), and `--port` without a value is an `argv:` issue. Pinned in Task 1, `argv.test.ts`.
4. A store write when the parent directory is missing must fail with an error and leave no temp file behind. Pinned in Task 2, `file-store.test.ts`.
5. The DSN is a secret, so error messages must not echo it. A rejected DSN prints the path and the rule only, never the value. This includes TOML syntax errors: toml-patch's message quotes the source line (verified: `Error parsing TOML (2, 7):\ndsn = https://k@e/1 …`), so only `line L, column C: invalid TOML` is kept. Pinned in Task 1, `toml.test.ts` and `load.test.ts`.
6. A numeric env value is not loosely coerced: `" "`, `"0x10"` and `"1e3"` are invalid for every numeric field (`Number(" ")` is 0). Pinned in Task 1, `fields.test.ts`.

Verified toml-patch 3.3.5 behaviour: integers parse as `number`; deleting the last key of a section leaves an empty `[section]` header (accepted, valid TOML); comments on other lines survive.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AppConfig` | new | `Readonly<{ dataDir: string; server: Readonly<{ port: number \| undefined; open: boolean; browser: string }>; storage: Readonly<{ databasePath: string; busyTimeoutMs: number }>; telemetry: Readonly<{ dsn: string \| undefined; environment: string; release: string \| undefined; tracesSampleRate: number; logs: boolean }>; log: Readonly<{ level: LogLevel }> }>` | yes |
| `LogLevel` | new | `"debug" \| "info" \| "warn" \| "error"` | yes |
| `ConfigIssue` | new | `{ readonly source: string; readonly path: string; readonly message: string }` (source = `argv`, `--port`, `--no-open`, a `LIVESPEC_*` name, or `config.toml`; path = dotted file key or `""` for a file-level syntax error) | yes |
| `ConfigError` | new | `class ConfigError extends Error { readonly exitCode = 2; readonly issues: readonly ConfigIssue[] }`; `message` = issues joined by `\n`, each `${source}: ${path} ${message}` (or `${source}: ${message}` when path is empty) | yes |
| `ProcessInput` | new | `{ argv: readonly string[]; env: Readonly<Record<string, string \| undefined>>; platform: NodeJS.Platform; home: string }` | yes |
| `readProcessInput` | new | `() => ProcessInput` (the only reader of `process.argv`/`process.env`) | yes |
| `loadAppConfig` | new | `(input: ProcessInput) => Promise<AppConfig>`; throws `ConfigError` | yes |
| `resolveDataDir` | modified (moved from `apps/web/.../data-dir.ts` into `@livespec/config`) | `(env, platform, home) => string`; a relative `LIVESPEC_DATA_DIR` throws `ConfigError` with source `LIVESPEC_DATA_DIR` | no (internal) |
| `PartialSettings` | new | internal: `{ [section]?: { [prop: string]: string \| number \| boolean } }` keyed by `AppConfig` props; the result type of the argv, env and file readers | no |
| `ConfigFileValues` | new | `{ [section in "server" \| "storage" \| "telemetry" \| "log"]?: Record<string, string \| number \| boolean> }`: known keys only, file key names (snake_case) | yes |
| `ConfigPatch` | new | `{ [section]?: { [fileKey: string]: string \| number \| boolean \| null } }`; `null` removes the key | yes |
| `ConfigFileStore` | new | `interface { read(): Promise<ConfigFileValues>; write(patch: ConfigPatch): Promise<void> }`; both throw `ConfigError` (source `config.toml`) on invalid or malformed content | yes |
| `createConfigFileStore` | new | `(path: string, fs?: AtomicFs) => ConfigFileStore` | yes |
| `AtomicFs` | new | the fs seam: `{ readText(path): Promise<string \| undefined>; writeTemp(path, text, mode): Promise<void>; rename(from, to): Promise<void>; remove(path): Promise<void>; syncDir?(dir): Promise<void> }`; default implementation on `node:fs/promises` (`open` `wx` + `writeFile` + `sync` + `chmod`; `syncDir` fsyncs the parent directory after the rename, added in fix wave 2 for durability of the rename) | no (test seam) |
| `readConfigText` / `patchConfigText` | new | `(text: string) => Result<ConfigFileValues, ConfigIssue[]>` / `(text: string, patch: ConfigPatch) => Result<string, ConfigIssue[]>` (`Result` from `@livespec/contracts`) | yes |
| `@livespec/config/testing` | new | `testAppConfig(overrides?: DeepPartial<AppConfig>): AppConfig` (frozen; `dataDir` `/tmp/livespec-test`); `createMemoryConfigFileStore(text?: string): ConfigFileStore & { text(): string }`; also exports `type DeepPartial<T>` (added in apply: test callers type their overrides with it) | yes |
| `config.toml` | new file format | sections `[server]` `port`, `open`; `[storage]` `database_path`, `busy_timeout_ms`; `[telemetry]` `dsn`, `environment`, `release`, `traces_sample_rate`, `logs`; `[log]` `level`; other keys preserved and ignored | yes |
| Env variables | new | `LIVESPEC_PORT`, `LIVESPEC_OPEN`, `LIVESPEC_BROWSER`, `LIVESPEC_STORAGE_DATABASE_PATH`, `LIVESPEC_STORAGE_BUSY_TIMEOUT_MS`, `LIVESPEC_TELEMETRY_DSN`, `LIVESPEC_TELEMETRY_ENVIRONMENT`, `LIVESPEC_TELEMETRY_RELEASE`, `LIVESPEC_TELEMETRY_TRACES_SAMPLE_RATE`, `LIVESPEC_TELEMETRY_LOGS`, `LIVESPEC_LOG_LEVEL` (existing: `LIVESPEC_DATA_DIR`) | yes |
| `DaemonDeps` | modified | removes `argv`, `env`, `platform`, `home`; adds `loadConfig: () => Promise<AppConfig>` | no (app internal) |
| `OpenBrowserDeps` | modified | removes `platform`, `env`; adds `command: string` | no |
| CLI `--port`, `--no-open` | unchanged | as in `app-daemon` | yes |

---

## Task 1: Config package and loader — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/config/package.json`, `packages/config/README.md`
- Create: `packages/config/src/index.ts` (public exports), `src/app-config.ts` (`AppConfig`, `LogLevel`, `ConfigFileValues`, `ConfigPatch`, `PartialSettings`), `src/errors.ts` (`ConfigIssue`, `ConfigError`), `src/fields.ts` (field table), `src/sources/argv.ts`, `src/sources/env.ts`, `src/sources/toml.ts`, `src/data-dir.ts`, `src/defaults.ts` (platform/dataDir-dependent defaults), `src/read-file.ts` (missing → `""`), `src/merge.ts` (per-field precedence, relative path resolution), `src/freeze.ts`, `src/load.ts` (`loadAppConfig`, composes only), `src/process-input.ts` (`readProcessInput`), `src/testing.ts`
- Test: `packages/config/src/{errors,fields,data-dir,load,testing}.test.ts`, `src/sources/{argv,env,toml}.test.ts`
- Modify: `bun.lock`

**Interfaces:**
- Produces: `AppConfig`, `LogLevel`, `ConfigIssue`, `ConfigError`, `ConfigFileValues`, `ConfigPatch`, `ProcessInput`, `readProcessInput`, `loadAppConfig`, `testAppConfig` (Contracts). Internally, `fields.ts` exports `FIELDS: readonly Field[]` with `{ section, prop /* AppConfig key */, fileKey?: string /* absent = env-only, e.g. server.browser */, env: string, schema /* valibot, typed file value */, fromString(raw): Result<unknown, string> /* strict env/argv coercion; error = fixed message */ }`. The issue path is `fileKey ?? prop` in snake_case. `defaults.ts` holds the defaults because two of them depend on `platform` and `dataDir`. Task 2 reuses `FIELDS` and `sources/toml.ts` (`parseConfigToml(text): Result<{ raw: Record<string, unknown>; values: ConfigFileValues }, ConfigIssue[]>`, where `raw` is the full parsed object including unknown keys, used by the patcher).

- [ ] **Step 1: Scaffold.** Copy `packages/sample` to `packages/config` and rename it `@livespec/config`. Set `exports` to `{ ".": "./src/index.ts", "./testing": "./src/testing.ts" }`. Run `bun add -E valibot @decimalturn/toml-patch --cwd packages/config`, add `"@livespec/contracts": "workspace:*"` to `dependencies`, and run `bun install`. Delete the copied `src/index.ts`/`index.test.ts` bodies. Run `bun test tests/repo`. Expected: PASS (versions, license and workspace invariants accept the new manifest).
- [ ] **Step 2: Failing tests for `ConfigError`** in `errors.test.ts`:
  - `new ConfigError([{source:"config.toml",path:"telemetry.traces_sample_rate",message:"must be between 0 and 1"},{source:"--port",path:"server.port",message:"must be an integer from 1 to 65535"}])` gives `.exitCode` `2` and `.message === "config.toml: telemetry.traces_sample_rate must be between 0 and 1\n--port: server.port must be an integer from 1 to 65535"`.
  - An empty path renders `config.toml: <message>`.
- [ ] **Step 3:** Implement `errors.ts`. Run `bun test packages/config`. Expected: PASS.
- [ ] **Step 4: Failing tests for the field rules** in `fields.test.ts`, table-driven over `FIELDS`:
  - `server.port`: `fromString` accepts `"5000"`; rejects `"0"`, `"70000"`, `"abc"`, `"1.5"`, `""`, `" "`.
  - `storage.busy_timeout_ms`: rejects `4999`, accepts `5000`.
  - `telemetry.dsn`: accepts `https://k@e.example/1` and `http://…`; rejects `ftp://errors.example/1` and `not a url`.
  - `telemetry.traces_sample_rate`: accepts `0`, `0.25`, `1`; rejects `2`, `-0.1`.
  - `log.level`: accepts the four levels; rejects `verbose`.
  - booleans: `fromString` accepts `true`/`false`/`1`/`0` and rejects `yes`; the schema rejects the string `"yes"`.
  - non-empty strings reject `""`.
  - every numeric field: `fromString` rejects `" "`, `"0x10"`, `"1e3"` (strict patterns: `^\d+$` for integers, `^\d+(\.\d+)?$` for the rate).
  - Env names: `LIVESPEC_PORT`, `LIVESPEC_OPEN`, `LIVESPEC_BROWSER`, and `LIVESPEC_<SECTION>_<KEY>` upper-case for the rest (assert the full list from Contracts).
  - `server.browser` is marked env-only (no file key).
- [ ] **Step 5:** Implement `fields.ts` with Valibot (`v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535))`, etc.). Issue messages are fixed strings and never include the value. Run the tests. Expected: PASS.
- [ ] **Step 6: Failing tests for the sources:**
  - `argv.test.ts`: `readArgv(argv): Result<{ port?: number; open?: false }, ConfigIssue[]>`. Port the 5 cases from `tests/web/daemon/args.test.ts`: `--no-open --port 5000`, `--port=5000`, invalid ports giving source `--port` and path `server.port`, `--bogus` giving source `argv` with a message containing `--bogus`, and `--port` with no value giving source `argv`. Also cover `--port 1 --port 2` → 2.
  - `env.test.ts`: `readEnv(env): Result<partial values keyed by prop path, ConfigIssue[]>`. `LIVESPEC_LOG_LEVEL=""` → unset. `" "` → issue `LIVESPEC_LOG_LEVEL` / `log.level`. `LIVESPEC_TELEMETRY_LOGS=1` → true. Variables that are not `LIVESPEC_*`, or unknown `LIVESPEC_*` names such as `LIVESPEC_XFF_DEPTH`, are ignored.
  - `toml.test.ts`: `parseConfigToml`. Valid sections give typed values. `[future] x = 1` and `[log] colour = "auto"` are ignored. `log = "debug"` → issue path `log`. `[server] port = "5000"` → issue `config.toml` / `server.port`. `[server] browser = "x"` is ignored. Invalid TOML (`a = `) → one issue with source `config.toml` and empty path. `[telemetry]\ndsn = https://k@e/1` → one issue whose message is `line 2, column 7: invalid TOML` and does not contain `https://k@e/1`.
- [ ] **Step 7:** Implement `sources/argv.ts` (`node:util` `parseArgs`, strict), `sources/env.ts` and `sources/toml.ts` (toml-patch `parse`). Line and column come from one helper `syntaxPosition(message)` that matches the `(L, C)` in `Error parsing TOML (L, C):`. If it doesn't match, the message is `invalid TOML` with no position, never the raw library message. Run. Expected: PASS.
- [ ] **Step 8: Move data dir resolution.** Move the 7 `resolveDataDir` cases from `tests/web/daemon/data-dir.test.ts` into `packages/config/src/data-dir.test.ts` (the relative case now expects `ConfigError` with source `LIVESPEC_DATA_DIR` and empty path, so the message is `LIVESPEC_DATA_DIR: must be an absolute path`). Run (FAIL). Move `resolveDataDir` into `src/data-dir.ts`. Run. Expected: PASS.
- [ ] **Step 9: Failing loader tests** in `load.test.ts`. Each case uses a temp dir as `LIVESPEC_DATA_DIR`, and a test name matches each spec scenario:
  - "Defaults when nothing is configured" (Linux) and "macOS browser default".
  - "The value is frozen": assigning `config.log.level` or `config.server` throws.
  - "Argv wins over env and file" (5003); "Env wins over the file"; "The file wins over the default"; "The file is read from the data directory".
  - "Empty variable and missing file".
  - "Section variable name" (0.25).
  - "Boolean forms", "Busy timeout below the minimum", "DSN that is not an http URL" (and the message does not contain `ftp://errors.example/1`), "Relative database path" (`<d>/db/main.db`; an absolute path is kept as is), "Open flag and browser from the environment", "--no-open".
  - "Out-of-range value in the file", "Invalid environment variable", "Several invalid values are all reported" (`--port 70000` plus `[log] level = 3` gives both lines), "Malformed file", "Unknown keys are ignored".
- [ ] **Step 10:** Implement the units: `read-file.ts` (`readConfigFile(path): Promise<string>`, where ENOENT gives `""` and other errors such as EACCES or a directory propagate, leading to exit 1), `defaults.ts` (`defaults(platform, dataDir): AppConfig` values), `merge.ts` (`merge(defaults, file, env, argv): AppConfig` per field, argv ?? env ?? file ?? default, resolving a relative `databasePath` against `dataDir`), `freeze.ts` (`deepFreeze`). `load.ts` only composes them: resolve the data dir, read, run the three sources, throw one `ConfigError` with all issues, merge, freeze. Run. Expected: PASS.
- [ ] **Step 11:** Failing test for `readProcessInput`: it returns `argv` without the first two entries and `home` equal to `os.homedir()`. Then implement `process-input.ts`. Run. Expected: PASS.
- [ ] **Step 12:** Failing test for `testAppConfig(overrides)`: an override of `server.port` is applied, the result is frozen, and the other fields are the defaults. Then implement it in `testing.ts`, merged over `defaults("linux", "/tmp/livespec-test")` and frozen. Run. Expected: PASS.
- [ ] **Step 13:** Run `bun test packages/config && bunx tsc -p . && bunx oxlint --deny-warnings packages/config && bunx oxfmt --check packages/config`. Expected: all pass.
- [ ] **Step 14: Commit:** `git add packages/config bun.lock && git commit -m "feat(app-config): typed AppConfig loader with source precedence and validation"`

---

## Task 2: Config file store — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/config/src/file-text.ts` (`readConfigText`, `patchConfigText`), `src/file-store.ts` (`createConfigFileStore`, `AtomicFs`, `nodeAtomicFs`)
- Modify: `packages/config/src/index.ts`, `src/testing.ts` (`createMemoryConfigFileStore`)
- Test: `packages/config/src/file-text.test.ts`, `src/file-store.test.ts`, `src/testing.test.ts`, `src/load.test.ts` (Step 5)

**Interfaces:**
- Consumes: `FIELDS`, `parseConfigToml`, `ConfigIssue`, `ConfigError`, `ConfigFileValues`, `ConfigPatch` (Task 1); `Result`, `ok`, `err` from `@livespec/contracts`.
- Produces: `ConfigFileStore`, `createConfigFileStore`, `readConfigText`, `patchConfigText`, `createMemoryConfigFileStore` (Contracts).

- [ ] **Step 1: Failing tests** in `file-text.test.ts`:
  - "Comments and unknown keys survive a write": the input is `# my settings\n[telemetry]\ndsn = "https://a@e.example/1"\n\n[future]\nx = 1\n`, the patch is `{ telemetry: { dsn: "https://b@e.example/1" } }`, and the output contains `# my settings`, `https://b@e.example/1` and `[future]\nx = 1`.
  - "Invalid write is refused": a patch with `traces_sample_rate: 2` gives an `err` with a `telemetry.traces_sample_rate` issue.
  - "Removing a key": `log.level: null` removes `level`, and `readConfigText(out)` has no `log.level`.
  - "Malformed file is not overwritten": text `a = ` gives an `err` with source `config.toml`.
  - A patch adding a new section `log` to an empty text gives text that parses back to `{ log: { level: "debug" } }`.
  - A patch key not in `FIELDS` (`server.browser`, `future.x`) is refused with an issue.
- [ ] **Step 2:** Implement `file-text.ts`. `readConfigText` is `parseConfigToml(text)` mapped to `values`. `patchConfigText` takes `raw` from `parseConfigToml`, deep-copies it, apply the patch (`null` → `delete`), validate the known keys of the resulting object through `FIELDS`, then `patch(text, next)`. Run. Expected: PASS.
- [ ] **Step 3: Failing tests** in `file-store.test.ts` (temp dirs):
  - "Write sets mode 0600": a write to a missing file, then a `chmod 0644` and a second write; after each, `stat().mode & 0o777 === 0o600` and the patched value is read back.
  - "Failure mid-write keeps the old file": an `AtomicFs` wrapping `nodeAtomicFs` whose `rename` throws; after `write` rejects, the old content is unchanged and the directory has no `*.tmp`.
  - "Invalid write is refused" and "Malformed file is not overwritten" at store level: the content is byte-identical afterwards and `ConfigError` is thrown.
  - `read()` on a missing file → `{}`.
  - Review Focus 4: a write when the parent directory is missing rejects and leaves no temp file.
- [ ] **Step 4:** Implement `file-store.ts`. `write` validates through `patchConfigText` before any I/O, then writes `${path}.${crypto.randomUUID()}.tmp`: `open(tmp, "wx", 0o600)`, write, `sync`, close, `chmod(tmp, 0o600)`, then `rename(tmp, path)`. On any failure it best-effort removes `tmp` and rethrows. Add a code comment that concurrent `write` calls are last-writer-wins (a single settings page is the only writer). Run. Expected: PASS.
- [ ] **Step 5: Load after a removed key.** Add to `load.test.ts` "Removing a key → default": write with the store `log.level = "warn"`, then `null`, then `loadAppConfig` gives `info`. Run. Expected: PASS.
- [ ] **Step 6: Memory fake.** Test `createMemoryConfigFileStore("[log]\nlevel = \"warn\"\n")`: `read()` gives `{ log: { level: "warn" } }`, `write({ log: { level: "error" } })` updates `text()`, and an invalid write throws `ConfigError` with `text()` unchanged. Implement it over `patchConfigText`/`readConfigText`. Run. Expected: PASS.
- [ ] **Step 7:** Run `bun test packages/config`, tsc, oxlint and oxfmt as in Task 1, Step 13. Expected: pass.
- [ ] **Step 8: Commit:** `git commit -m "feat(app-config): atomic 0600 config file store preserving comments"`

---

## Task 3: Daemon reads AppConfig — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `apps/web/src/lib/server/daemon/daemon.ts`, `browser.ts`, `data-dir.ts` (keep `ensureDataDir` only), `apps/web/src/main.ts`, `apps/web/package.json` (add `"@livespec/config": "workspace:*"` to `devDependencies`, like `@livespec/adapter-bun`, since the binary bundles it)
- Delete: `apps/web/src/lib/server/daemon/args.ts`, `tests/web/daemon/args.test.ts` (its cases moved to Task 1)
- Test: `tests/web/daemon/daemon.test.ts`, `browser.test.ts`, `data-dir.test.ts` (keep the `ensureDataDir` case), `tests/web/executable.test.ts`

**Interfaces:**
- Consumes: `AppConfig`, `ConfigError`, `loadAppConfig`, `readProcessInput`, `testAppConfig` (Task 1).
- Produces: `DaemonDeps` and `OpenBrowserDeps` as modified in Contracts.

- [ ] **Step 1: Failing unit tests.** In `daemon.test.ts`, `setup()` gains an explicit option `config?: DeepPartial<AppConfig>` and builds `loadConfig: async () => testAppConfig({ ...over.config, dataDir: dir, server: { browser: "xdg-open", ...over.config?.server } })`, and existing cases switch from `argv` to config overrides (`server: { open: false }`, `server: { port: 9 }`). Replace "bad flag → usage error exit 2" with "config error → exit 2": `loadConfig` rejects with a `ConfigError` holding `--bogus`, stderr contains `--bogus`, exit is `[2]`, and nothing was served. Add "loadConfig other error → exit 1". In `browser.test.ts`, replace the `platform`/`env` cases with `command: "open"`, `"xdg-open"` and `"/custom/browser"` being spawned with the URL. Run `bun test tests/web/daemon`. Expected: FAIL (type and behaviour).
- [ ] **Step 2:** Implement the `DaemonDeps` change in `daemon.ts`. Call `await deps.loadConfig()` first, with `ConfigError` → `exit(error.exitCode)` and other errors → `exit(1)`. `acquire` uses `config.dataDir`, `listen` uses `config.server.port`, and `present` uses `config.server.open` and `config.server.browser`. Change `openBrowser` to `command`. Delete `args.ts` and `resolveDataDir`. Run `bun test tests/web/daemon`. Expected: PASS.
- [ ] **Step 3: Failing executable tests** in `tests/web/executable.test.ts`, written before `main.ts` changes so they fail first:
  - "Port from config.toml": write `[server]\nport = <freePort()>\nopen = false\n` into the data dir before launch. Stdout has `Listening on http://127.0.0.1:<n>/` and the tokened URL, and `browser.log` does not exist.
  - "Invalid config.toml stops start-up": `[telemetry]\ntraces_sample_rate = 2\n`. Exit code is `2` and stderr contains `config.toml: telemetry.traces_sample_rate`. Change `expectStartupFailure` to return `{ code, stderr }` and update its existing callers to destructure `stderr`.
  - "Port from the environment in use is fatal": `LIVESPEC_PORT=<held port>`, non-zero exit, and stderr contains the port.
  - Extend "Invalid arguments are refused" coverage if it is missing: `--port 70000` and `--bogus` give exit `2`.
  Run `bun test tests/web/executable.test.ts`. Expected: the new config cases FAIL.
- [ ] **Step 4:** Update `main.ts`: remove `homedir`, `process.argv` and `process.env`, and pass `loadConfig: () => loadAppConfig(readProcessInput())`. `process.pid`, `process.exit`, `process.on` are not env or argv reads and stay. `platform` is no longer a dep. Add the workspace dependency and run `bun install`.
- [ ] **Step 5:** Run `bun test tests/web`. Expected: PASS (the build runs in `beforeAll`).
- [ ] **Step 6:** Run `bun run typecheck && bun run lint`. Expected: pass. When Task 2 runs in a parallel lane, run `bun run --filter @livespec/web typecheck` and `bunx oxlint --deny-warnings apps/web tests/web` instead; the whole-repo check is in Task 4.
- [ ] **Step 7: Commit:** `git commit -m "refactor(app-daemon): take start-up settings from AppConfig"`

---

## Task 4: Environment access invariant — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** Task 2, Task 3 (Task 3 carries over from tasks.md: the scan passes only once `main.ts` no longer reads `process.env`. Task 2 is added because step 4.2 runs `bun run check` on the whole branch)

**Files:**
- Create: `tests/repo/config-env.test.ts`
- Modify: `tests/repo/helpers.ts` (move `stripComments` here from `contracts-guard.test.ts`), `tests/repo/contracts-guard.test.ts` (import it)

**Interfaces:**
- Consumes: `ROOT`, `stripComments` from `tests/repo/helpers.ts`.
- Produces: `findEnvReads(files: { path: string; text: string }[]): string[]`, exported from the test file like `findViolations` in `contracts-guard.test.ts`.

- [ ] **Step 1: Failing tests.**
  - "A violation is reported": `findEnvReads([{ path: "apps/web/src/x.ts", text: "const a = process.env.X;" }])` equals `["apps/web/src/x.ts: reads process.env"]`.
  - The same for `Bun.env`, `process.argv`, `Bun.argv`, `import.meta.env` and `import { env } from "$env/dynamic/private"`.
  - A comment-only mention (`// process.env`) is not reported (`stripComments` moved to `helpers.ts`; `contracts-guard.test.ts` still passes).
  - Paths under `packages/config/src/` and `packages/adapter-bun/` are exempt.
  - "Invariant holds on the repository": glob `apps/*/src/**/*.{ts,js,svelte}` and `packages/*/src/**/*.{ts,js}`, excluding `*.test.ts`, and expect `findEnvReads(files)` to equal `[]`.
- [ ] **Step 2:** Implement `findEnvReads`. Run `bun test tests/repo/config-env.test.ts`. Expected: PASS.
- [ ] **Step 3:** Run `bun run check`. Expected: every step passes (typecheck, lint, format:check, test, build).
- [ ] **Step 4: Commit:** `git commit -m "test(app-config): only the config package reads env and argv"`

---

## Scenario → test

**app-config**
- Defaults when nothing is configured → `packages/config/src/load.test.ts` "Defaults when nothing is configured"
- The value is frozen → `load.test.ts` "The value is frozen"
- macOS browser default → `load.test.ts` "macOS browser default"
- Section variable name → `load.test.ts` "Section variable name"
- Boolean forms → `load.test.ts` "Boolean forms"; `fields.test.ts` booleans
- Busy timeout below the minimum → `load.test.ts`; `fields.test.ts` busy_timeout_ms
- DSN that is not an http URL → `load.test.ts`; `fields.test.ts` dsn
- Relative database path → `load.test.ts` "Relative database path"
- Open flag and browser from the environment → `load.test.ts`
- --no-open → `load.test.ts` "--no-open"; `sources/argv.test.ts`
- Empty variable and missing file → `load.test.ts`; `sources/env.test.ts`
- Argv wins over env and file → `load.test.ts`
- Env wins over the file → `load.test.ts`
- The file wins over the default → `load.test.ts`
- The file is read from the data directory → `load.test.ts`
- Out-of-range value in the file → `load.test.ts`; `tests/web/executable.test.ts` "Invalid config.toml stops start-up"
- Invalid environment variable → `load.test.ts`
- Several invalid values are all reported → `load.test.ts`
- Malformed file → `load.test.ts`; `sources/toml.test.ts`
- Unknown keys are ignored → `load.test.ts`; `sources/toml.test.ts`
- Comments and unknown keys survive a write → `file-text.test.ts`
- Invalid write is refused → `file-text.test.ts`; `file-store.test.ts`
- Removing a key → `file-text.test.ts`; `load.test.ts` "Removing a key → default"
- Malformed file is not overwritten → `file-text.test.ts`; `file-store.test.ts`
- Write sets mode 0600 → `file-store.test.ts`
- Failure mid-write keeps the old file → `file-store.test.ts`
- Invariant holds on the repository → `tests/repo/config-env.test.ts`
- A violation is reported → `tests/repo/config-env.test.ts`

**app-daemon**
- Requested port is used → `tests/web/executable.test.ts` "serves on the requested port" (existing)
- Invalid arguments are refused → `packages/config/src/sources/argv.test.ts`; `tests/web/daemon/daemon.test.ts` "config error → exit 2"; `executable.test.ts` exit 2 for `--port 70000`/`--bogus`
- Port from config.toml → `executable.test.ts` "Port from config.toml"
- Port from the environment in use is fatal → `executable.test.ts` "Port from the environment in use is fatal"
- Invalid config.toml stops start-up → `executable.test.ts` "Invalid config.toml stops start-up"
