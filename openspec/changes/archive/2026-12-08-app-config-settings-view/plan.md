# App Config Settings View Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/app-config/spec.md` and `design.md`.

**Goal:** `@livespec/config` offers a settings service whose view is safe to send to the browser (sources, editability, secrets as set / not set) and whose write reports every issue on a form field or on the form (issue #104).

**Architecture:** The field table gains a field name and a secret flag. Precedence moves into `resolveSetting`, which both `merge()` and the new view use, so start-up and the view cannot diverge. A new `settings/` module holds three pure units (view, patch, issues) and a thin service over the existing `ConfigFileStore`.

**Tech Stack:** Bun 1.4 (`bun:test`), TypeScript, Valibot 1.6, `@decimalturn/toml-patch` (through the existing store), `@livespec/contracts` `Result`.

## Global Constraints

- Bun only; no new dependency; exact versions unchanged.
- English for code, comments, docs and commits; `oxlint --deny-warnings` and `oxfmt` must pass (`bun run check`).
- No `process.env` / argv reads outside `packages/config/src`; the service takes a `ProcessInput`.
- `loadAppConfig` output, startup `ConfigError` text and the `ConfigFileStore` contract stay unchanged; existing tests stay green without edits.
- No value (submitted, stored, env or argv) in any issue message or in a secret entry of the view.
- TDD: each test is written and seen failing before the code. Follow `coding-standards` and `ddd-standards` (pure units, no god function).

## Review Focus

- A non-scalar entry from the browser (`{ level: {} }`, an array) must be a field issue with the field's rule, never reach the TOML patcher (test in Task 2, `patch.test.ts`).
- A runtime key that is not a `SettingField` (`browser`, `__proto__`, `dsn` without `_`) is a form-level `unknown setting` issue; check with `SETTING_FIELDS.includes(key)`, never `in` or a property lookup on an object (test in Task 2 pins `__proto__` and `constructor`).
- Secret probing: `_dsn` equal to the env DSN must be refused like any other value; equality no-op applies to non-secret fields only (test in Task 2, service).
- Read-only + `null`: `null` for an `env`-sourced field is a refusal, not a no-op, even if the file does not set it (test in Task 2).
- The returned view after a write is re-read from the store, not computed from the patch, so it reflects exactly what the next start sees (test in Task 2, "The view follows a save").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `Field` (`fields.ts`) | modified | adds `readonly name?: SettingField` (set iff `fileKey` is set) and `readonly secret: boolean` | no |
| `SettingField` (`fields.ts`) | new | `"port" \| "open" \| "databasePath" \| "busyTimeoutMs" \| "_dsn" \| "environment" \| "release" \| "tracesSampleRate" \| "logs" \| "level" \| "teaConfig"` | yes |
| `SETTING_FIELDS` (`fields.ts`) | new | `readonly SettingField[]` in field-table order; the `SettingField` union is written out and a test pins it against the table (compile-time drift is caught by that test) | yes |
| `SettingSource` (`merge.ts`) | new | `"argv" \| "env" \| "file" \| "default"` | yes |
| `resolveSetting` (`merge.ts`) | new | `(field: Field, layers: SettingLayers, base: AppConfig) => { value: Scalar \| undefined; source: SettingSource }`; `SettingLayers = { argv: PartialSettings; env: PartialSettings; file: PartialSettings }`, also in `merge.ts` | no |
| `readProcessLayers` (`process-layers.ts`; planned in `load.ts`, moved in the final-review fix wave so `settings/service.ts` does not depend on the `loadAppConfig` module) | new | `(input: ProcessInput) => { dataDir: string; env: Result<PartialSettings, ConfigIssue[]>; argv: Result<PartialSettings, ConfigIssue[]> }`; argv layer already shaped `{ server: {...} }`; throws `ConfigError` for an invalid `LIVESPEC_DATA_DIR` (as today) | no |
| `SettingView` | new | `Readonly<{ field: SettingField; path: string; source: SettingSource; editable: boolean } & ({ secret: false; value: Scalar \| null } \| { secret: true; set: boolean })>` | yes |
| `SettingsView` | new | `Readonly<Record<SettingField, SettingView>>` | yes |
| `SettingsPatch` | new | `Partial<Record<SettingField, Scalar \| null>>` (runtime may carry other keys) | yes |
| `SettingsIssue` | new | `Readonly<{ field?: SettingField; message: string }>` | yes |
| `ConfigSettings` | new | `interface { readSettingsView(): Promise<SettingsView>; writeSettings(patch: SettingsPatch): Promise<Result<SettingsView, readonly SettingsIssue[]>> }`; read throws `ConfigError` on an invalid file; write returns `err` for every expected failure, rethrows I/O errors | yes |
| `createConfigSettings` | new | `(deps: { input: ProcessInput; store: ConfigFileStore }) => ConfigSettings`; throws `ConfigError` when the env or argv layer is invalid | yes |
| `buildSettingsView` (`settings/view.ts`) | new | `(layers: SettingLayers, base: AppConfig) => SettingsView` | no |
| `toConfigPatch` (`settings/patch.ts`) | new | `(patch: SettingsPatch, view: SettingsView) => Result<ConfigPatch, SettingsIssue[]>`; never emits an empty section | no |
| `entryToPatch` (`settings/patch.ts`) | new | `(key: string, value: unknown, view: SettingsView) => Result<{ field: Field; value: Scalar \| null } \| "skip", SettingsIssue>` | no |
| `toSettingsIssues` (`settings/issues.ts`) | new | `(issues: readonly ConfigIssue[]) => SettingsIssue[]` | no |
| `createTestConfigSettings` (`testing.ts`) | new | `(opts?: { argv?: string[]; env?: Record<string, string>; file?: string; platform?: NodeJS.Platform }) => { settings: ConfigSettings; store: ConfigFileStore & { text(): string } }`; env defaults to `{ LIVESPEC_DATA_DIR: "/tmp/livespec-test" }` merged under `opts.env`, platform `linux`, home `/home/test`, file `""` | yes (testing entry) |

Fixed issue texts (no values): read-only refusal `is set by <source> and cannot be changed here` (`<source>` is `env` or `argv`); unknown key `unknown setting` (form-level); non-scalar value: the field's `rule`.

---

## Task 1: Field names and shared precedence — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/config/src/fields.ts`, `packages/config/src/fields.test.ts`, `packages/config/src/merge.ts`, `packages/config/src/load.ts`
- Create: `packages/config/src/merge.test.ts`

**Interfaces:**
- Produces: `Field.name`, `Field.secret`, `SettingField`, `SETTING_FIELDS`, `SettingSource`, `SettingLayers`, `resolveSetting`, `readProcessLayers` (see Contracts).

- [ ] **Step 1: Write the failing field tests** in `fields.test.ts`, `describe("settings field names")`:
  - `full list`: `FIELDS.filter((f) => f.name).map((f) => [fieldPath(f), f.name])` equals `[["server.port","port"],["server.open","open"],["storage.database_path","databasePath"],["storage.busy_timeout_ms","busyTimeoutMs"],["telemetry.dsn","_dsn"],["telemetry.environment","environment"],["telemetry.release","release"],["telemetry.traces_sample_rate","tracesSampleRate"],["telemetry.logs","logs"],["log.level","level"],["forge.tea_config","teaConfig"]]`.
  - `only the DSN is secret`: `FIELDS.filter((f) => f.secret).map(fieldPath)` equals `["telemetry.dsn"]`.
  - `browser has no name`: `field("server.browser").name` is `undefined`.
  - `SETTING_FIELDS matches the table and is unique`: equals the names above in order; `new Set(SETTING_FIELDS).size === 11`.
- [ ] **Step 2:** Run `bun test packages/config/src/fields.test.ts`; expect FAIL (no `name`).
- [ ] **Step 3:** In `fields.ts` add `secret?: boolean` to `Spec` (set on the DSN only), derive `name` in `define()` as `fileKey === undefined ? undefined : (secret ? "_" : "") + prop` and `secret: spec.secret ?? false`; export `SettingField` (explicit union) and `SETTING_FIELDS` (derived from `FIELDS`, cast to `SettingField[]`; the Step 1 test pins equality with the union's members).
- [ ] **Step 4:** Run the field tests; expect PASS.
- [ ] **Step 5: Write the failing precedence tests** in `merge.test.ts` using `defaults("linux", "/d")` and `FIELDS`:
  - `argv wins` (`port`: argv 5003, env 5002, file 5001) → `{ value: 5003, source: "argv" }`.
  - `env wins over file` (`level`: env `debug`, file `warn`) → `{ value: "debug", source: "env" }`.
  - `file wins over default` (`tracesSampleRate` 0.5 in file) → `{ value: 0.5, source: "file" }`.
  - `default` (`level`, empty layers) → `{ value: "info", source: "default" }`; `release` → `{ value: undefined, source: "default" }`.
  - `relative path is raw`: file `databasePath: "db/main.db"` → `{ value: "db/main.db", source: "file" }`.
- [ ] **Step 6:** Run `bun test packages/config/src/merge.test.ts`; expect FAIL.
- [ ] **Step 7:** Implement `resolveSetting` in `merge.ts` (layers checked in order argv, env, file; else `base[field.section][field.prop]`); rewrite `merge()` to call it per field (keeping its signature and the relative `databasePath` resolution). Extract `readProcessLayers(input)` from `loadAppConfig` (data dir, `readEnv`, `readArgv` wrapped as `{ server: {...} }`); `loadAppConfig` keeps reading the file and collecting issues in the same order (file, env, argv).
- [ ] **Step 8:** Run `bun test packages/config`; expect all PASS, including the untouched `load.test.ts`.
- [ ] **Step 9: Commit** `feat(config): settings field names and shared precedence`.

---

## Task 2: Settings view and write — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/config/src/settings/types.ts`, `view.ts`, `view.test.ts`, `patch.ts`, `patch.test.ts`, `issues.ts`, `issues.test.ts`, `service.ts`, `service.test.ts`

**Interfaces:**
- Consumes: `FIELDS`, `Field.name`, `Field.secret`, `SETTING_FIELDS`, `resolveSetting`, `readProcessLayers`, `fileToSettings`, `defaults`, `fieldPath`, `formatIssue`, `ConfigError`, `ConfigFileStore`, `createMemoryConfigFileStore` (tests).
- Produces: `SettingView`, `SettingsView`, `SettingsPatch`, `SettingsIssue`, `ConfigSettings`, `createConfigSettings`, `buildSettingsView`, `toConfigPatch`, `toSettingsIssues` (see Contracts).

- [ ] **Step 1: Write failing `view.test.ts`** with layers built by hand and `defaults("linux", "/d")`:
  - defaults: `view.level` equals `{ field: "level", path: "log.level", source: "default", editable: true, secret: false, value: "info" }`; `view.release.value` is `null`; `view._dsn` equals `{ field: "_dsn", path: "telemetry.dsn", source: "default", editable: true, secret: true, set: false }`; `Object.keys(view)` equals `SETTING_FIELDS`.
  - env layer `level: "debug"` + file `warn` → source `env`, `editable: false`, value `debug`; argv `port: 5003` → source `argv`, not editable; argv `open: false` → `open` value false, source `argv`.
  - file `databasePath: "db/main.db"` → value `db/main.db`.
  - DSN in file, then in env: `_dsn.set` true, sources `file` / `env`, `"value" in view._dsn` false, and `JSON.stringify(view)` contains neither the DSN nor `key@errors.example`.
- [ ] **Step 2:** Run `bun test packages/config/src/settings/view.test.ts`; expect FAIL.
- [ ] **Step 3:** Implement the types in `types.ts` and `buildSettingsView` in `view.ts` (one entry per field with a `name`; `editable = source === "file" || source === "default"`; secret entries built without a `value` key; result frozen).
- [ ] **Step 4:** Run the view tests; expect PASS.
- [ ] **Step 5: Write failing `patch.test.ts` and `issues.test.ts`**, the view built with `buildSettingsView`:
  - `toConfigPatch({}, view)` → `ok({})`; `{ tracesSampleRate: 0.25, level: null }` → `ok({ telemetry: { traces_sample_rate: 0.25 }, log: { level: null } })`.
  - non-secret equal to current (`level: "info"` at default; `level: "debug"` with env `debug`) → `ok({})`.
  - omitted and `undefined` entries (`{ level: undefined }`) → `ok({})`; `null` at source `default` (`level: null`, `_dsn: null` unset, `release: null`) → `ok({})`, no empty section.
  - `_dsn: ""` with no DSN, with file DSN, with env DSN → `ok({})`; `_dsn: null` with file DSN → `ok({ telemetry: { dsn: null } })`; `_dsn: null` with env DSN → `err` with field `_dsn`; `release: null` at default → `ok({})`.
  - several refusals in one patch (`browser: 1`, `level: "warn"` with env `level`) → both issues returned.
  - wrongly typed `port: "80"` is not refused here (scalar); the store's validation reports it on `port` (service test).
  - env `level: debug`: `level: "warn"` and `level: null` → `err([{ field: "level", message: "is set by env and cannot be changed here" }])`; env DSN `https://a@e.example/1` and `_dsn` set to the same string → `err` with field `_dsn`.
  - unknown keys `browser`, `dsn`, `constructor`, `__proto__` (via `JSON.parse`) → `err([{ message: "unknown setting" }])` with no `field`.
  - non-scalar `level: {}` and `port: [1]` → `err` with field `level` / `port` and that field's `rule` as message.
  - `issues.test.ts`: `{ source: "config.toml", path: "telemetry.traces_sample_rate", message: "must be between 0 and 1" }` → `{ field: "tracesSampleRate", message: "must be between 0 and 1" }`; `path: ""` (`line 1, column 1: invalid TOML`) → `{ message: "config.toml: line 1, column 1: invalid TOML" }`; `path: "log"` (`must be a table`) and `path: "log.colour"` → form-level with `config.toml:` prefix; `path: "server.browser"` (no name) → form-level.
  - Tests that pass invalid keys or values cast the argument (`as SettingsPatch`), since the type admits only known fields and scalars.
- [ ] **Step 6:** Run both test files; expect FAIL.
- [ ] **Step 7:** Implement `entryToPatch` in `patch.ts`, deciding one entry in this order: `undefined` → skip; key not in `SETTING_FIELDS` (`includes`) → form issue `unknown setting`; secret `""` → skip; non-scalar non-null → field rule issue; `null` with source `default` → skip; non-secret equal to `view[name].value` → skip; not editable → read-only issue; else `{ field, value }`. `toConfigPatch` loops over `Object.entries(patch)`, collects every issue, and adds each kept entry to `configPatch[section][fileKey]`, creating a section only when it gets an entry. Implement and `toSettingsIssues` in `issues.ts` (match `issue.path` against `fieldPath` of fields with a `name`, else `formatIssue(issue)`). Collect every issue, do not stop at the first.
- [ ] **Step 8:** Run both test files; expect PASS.
- [ ] **Step 9: Write failing `service.test.ts`**, one test per scenario of the delta spec's Settings view, Secrets in the settings view, Settings write, Secret write and Settings write issues requirements (names = scenario names, see the table below), using `createConfigSettings({ input, store: createMemoryConfigFileStore(text) })` with `input = { argv, env: { LIVESPEC_DATA_DIR: "/d", ...env }, platform: "linux", home: "/h" }`. Each refused write asserts `store.text()` is unchanged. Also: `createConfigSettings` with `LIVESPEC_LOG_LEVEL=verbose` throws `ConfigError`; a store whose `write` rejects with `new Error("disk")` makes `writeSettings` reject with it.
- [ ] **Step 10:** Run `bun test packages/config/src/settings/service.test.ts`; expect FAIL.
  - Tests passing wrongly typed values (`port: "80"`) or unknown keys cast as in Step 5.
- [ ] **Step 11:** Implement `createConfigSettings` in `service.ts`: at creation, `readProcessLayers`, throw `ConfigError` with the env and argv issues if either failed, and keep `defaults(input.platform, dataDir)` as the base; `readSettingsView` = `store.read()` → `fileToSettings` → `buildSettingsView`; `writeSettings` = read (on `ConfigError` return only `err(toSettingsIssues(e.issues))`, without evaluating the patch) → `toConfigPatch` → if the patch has entries, `store.write` (on `ConfigError` return mapped issues; other errors rethrow) → `ok(await readSettingsView())`.
- [ ] **Step 12:** Run `bun test packages/config`; expect all PASS.
- [ ] **Step 13: Commit** `feat(config): browser-safe settings view and field-mapped write`.

---

## Task 3: Public API, test helper and docs — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Easy
**Blocked by:** Task 2

**Files:**
- Modify: `packages/config/src/testing.ts`, `packages/config/src/testing.test.ts`, `packages/config/src/index.ts`, `packages/config/README.md`

**Interfaces:**
- Consumes: `createConfigSettings`, `createMemoryConfigFileStore`, the settings types.
- Produces: `createTestConfigSettings`; public exports of `@livespec/config`.

- [ ] **Step 1: Write the failing test** in `testing.test.ts`: `createTestConfigSettings({ env: { LIVESPEC_LOG_LEVEL: "debug" }, argv: ["--port", "5003"], file: "[telemetry]\nlogs = false\n" })` → view `level` source `env`, `port` source `argv`, `logs` value false source `file`; `writeSettings({ tracesSampleRate: 0.5 })` is ok and `store.text()` contains `traces_sample_rate = 0.5`.
- [ ] **Step 2:** Run `bun test packages/config/src/testing.test.ts`; expect FAIL.
- [ ] **Step 3:** Implement `createTestConfigSettings` (see Contracts); export `createConfigSettings`, `ConfigSettings`, `SettingsView`, `SettingView`, `SettingsPatch`, `SettingsIssue`, `SettingField`, `SettingSource`, `SETTING_FIELDS` from `index.ts`.
- [ ] **Step 4:** Run the test; expect PASS.
- [ ] **Step 5:** Add a "Settings view" section to `packages/config/README.md`: what `createConfigSettings` reads and writes, the field name table (path → name, `_dsn` secret), sources and editability, secret write rules (`""` keeps, `null` clears), issue shape (field or form-level, value-free), that an invalid `config.toml` must be repaired in the file (a write cannot repair it), and `createTestConfigSettings`.
- [ ] **Step 6:** Run `bun run check`; expect every step to pass.
- [ ] **Step 7: Commit** `docs(config): settings view API and test helper`.

---

## Scenario → test

All `service.test.ts` tests are in `packages/config/src/settings/service.test.ts`.

- The mapping is complete and unique → `fields.test.ts` "full list", "only the DSN is secret", "SETTING_FIELDS matches the table and is unique"; `service.test.ts` "The mapping is complete and unique"
- Defaults are editable → `service.test.ts` "Defaults are editable"
- A value set through env is read-only → `service.test.ts` "A value set through env is read-only"
- A value set through argv is read-only → `service.test.ts` "A value set through argv is read-only"
- --no-open is read-only → `service.test.ts` "--no-open is read-only"
- A file value is editable → `service.test.ts` "A file value is editable"
- Relative path is reported as written → `service.test.ts` "Relative path is reported as written"; `merge.test.ts` "relative path is raw"
- The view follows a save → `service.test.ts` "The view follows a save"
- Arguments and environment are fixed at creation → `service.test.ts` "Arguments and environment are fixed at creation" (mutates the `env` object passed in `input` after creation)
- A malformed file fails the read → `service.test.ts` "A malformed file fails the read"
- The DSN never appears in the view → `service.test.ts` "The DSN never appears in the view"; `view.test.ts` DSN case
- An unset DSN → `service.test.ts` "An unset DSN"
- A valid write returns the new view → `service.test.ts` "A valid write returns the new view"
- A read-only setting is refused → `service.test.ts` "A read-only setting is refused"
- An unchanged read-only setting is accepted → `service.test.ts` "An unchanged read-only setting is accepted"
- An unchanged default is not written → `service.test.ts` "An unchanged default is not written"
- An empty secret keeps the stored one → `service.test.ts` "An empty secret keeps the stored one"
- An empty secret is untouched in every state → `service.test.ts` "An empty secret is untouched in every state"
- A secret from env cannot be probed → `service.test.ts` "A secret from env cannot be probed"; `patch.test.ts` env DSN case
- A null secret from env is refused → `service.test.ts` "A null secret from env is refused"; `patch.test.ts` env DSN `null` case
- A null secret clears it → `service.test.ts` "A null secret clears it"
- A new secret is stored but not returned → `service.test.ts` "A new secret is stored but not returned"
- An invalid value maps to its field → `service.test.ts` "An invalid value maps to its field"
- An empty non-secret value maps to its field → `service.test.ts` "An empty non-secret value maps to its field"
- An invalid stored value maps to its field → `service.test.ts` "An invalid stored value maps to its field"
- A wrongly typed value maps to its field → `service.test.ts` "A wrongly typed value maps to its field"
- A section that is not a table is a form-level issue → `service.test.ts` "A section that is not a table is a form-level issue"; `issues.test.ts` `path: "log"` case
- A malformed file is a form-level issue → `service.test.ts` "A malformed file is a form-level issue"
- An unknown field is a form-level issue → `service.test.ts` "An unknown field is a form-level issue"; `patch.test.ts` unknown keys
- Issue messages carry no values → `service.test.ts` "Issue messages carry no values"
