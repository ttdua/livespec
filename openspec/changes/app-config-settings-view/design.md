## Context

`@livespec/config` resolves the frozen `AppConfig` once at start (`load.ts`): it resolves the data dir, parses `config.toml` (`sources/toml.ts`), the `LIVESPEC_*` variables (`sources/env.ts`) and argv (`sources/argv.ts`), then `merge.ts` picks per field argv > env > file > default and discards which layer won. Every setting is one entry of the `FIELDS` table (`fields.ts`: section, prop, optional file key, env name, schema, rule). `ConfigFileStore` (`file-store.ts`) reads `ConfigFileValues` (file keys, DSN in clear) and writes a `ConfigPatch`, throwing `ConfigError` whose issues are `{ source, path, message }` with `path` a dotted file key, a section name, or `""` for a TOML syntax or patch failure. Messages are fixed rule texts or TOML positions and never contain values.

Consumer: `ui-settings-library` (#64) builds a `form` remote function on top of this service; the DSN input is named `_dsn` (§1b), field issues go through `invalid(issue.<field>(...))`, and the page query is `.set()` from the write result.

## Goals / Non-Goals

**Goals:**
- A read of every file-backed setting with value, source and editability, with secrets reduced to set / not set.
- A write keyed by form field names whose every issue maps to a field or to the form.
- One owner of precedence and field rules: the view uses the same layers and table as `loadAppConfig`.

**Non-Goals:**
- Remote functions, the page, app events, hot reload, registering the service in the composition root (all `ui-settings-library`).
- Changing startup `ConfigError` messages or the `ConfigFileStore` contract.

## Decisions

**D1. A settings service in `@livespec/config`, built from the process input and a `ConfigFileStore`.** `createConfigSettings({ input, store })` parses the argv and env layers once at construction (they cannot change during the process; invalid layers throw `ConfigError`, as at start) and reads the file through the store on every call, so the view shows what the next start resolves after a save. Rejected: provenance captured by `loadAppConfig` (stale after a save) and a view built in `apps/web` (duplicates precedence, reads env outside the config package).

**D2. Field names live in the field table.** `Field` gains `name` and `secret`. `name` is the `AppConfig` prop, prefixed `_` when `secret` (only `telemetry.dsn` → `_dsn`). Props are already unique across sections (`port`, `open`, `databasePath`, `busyTimeoutMs`, `_dsn`, `environment`, `release`, `tracesSampleRate`, `logs`, `level`, `teaConfig`); a test pins uniqueness and the table. `SettingField` is an explicit string-literal union exported for the UI; a test checks it equals the table's names. Rejected: a separate mapping object (a second place to update when a field is added).

**D3. Precedence reports its source.** `merge.ts` gets `resolveSetting(field, layers, defaults)` returning `{ value, source }`; `merge()` uses it, so start-up and the view cannot diverge. `load.ts` extracts `readProcessLayers(input)` (data dir, env, argv layers with issues) for both callers.

**D4. View values are the raw source values.** The source is the one the next start uses; the view reports the raw value that source holds, before the relative `storage.database_path` resolution, so a form that round-trips a relative path keeps it relative. A default is the default value (`databasePath` is the absolute default). A setting with no value is `null`.

**D5. Shape.** `SettingsView` is a record keyed by `SettingField` (the page reads `view.level`). Each `SettingView` has `field`, `path` (`<section>.<file key>`), `source`, `editable` (`source` is `file` or `default`) and either `{ secret: false, value }` or `{ secret: true, set }`. A secret entry never has a `value` key, so serialising the view cannot leak the DSN.

**D6. Write semantics.** `writeSettings(patch)` takes `Partial<Record<SettingField, Scalar | null>>`, typed values (string coercion of form input is the remote function's Valibot job):
- an entry is a no-op when the field is omitted, when a non-secret value equals the field's current view value (the form resubmits every field, including read-only ones), or when a secret is `""` (keep the stored value, whatever the source);
- otherwise `null` removes the file key and a value sets it;
- a non-no-op entry for a field whose source is `argv` or `env` is refused with an issue on that field. Secrets never use the equality no-op, so a caller cannot probe an env DSN by resubmitting a guess;
- an unknown field name is a form-level issue;
- refusals are checked before the store is called, so a refused write touches nothing; every refusal of the patch is collected, not only the first;
- side effects of the equality no-op, both intended: writing a default value does not pin it into the file, and `null` on a field that is unset with no default (`release`) is a no-op;
- a secret `null` is a refusal when the source is `env` or `argv` (the DSN cannot be cleared from the page when the environment sets it);
- the store validates the patched file; its `ConfigError` issues are mapped (D7);
- success returns the new view. Expected failures are `err(issues)`; I/O failures still throw.

**D7. Issue mapping.** `SettingsIssue = { field?: SettingField; message: string }`. A store issue whose `path` equals a field's `<section>.<file key>` maps to that field with its rule text as message; any other path (`""`, a section, an unknown key) is form-level with the `formatIssue` text (`config.toml: line 3, column 1: invalid TOML`). Because the store validates the whole patched file, an invalid value already stored maps to its own field even when the write did not submit it. Refusals of the service itself (read-only, unknown field) use fixed texts: `is set by <source> and cannot be changed here`, `is not a known setting`. Messages keep the existing guarantee: no values.

**D8. Read of an invalid file.** If `config.toml` was edited after start and is no longer valid TOML or holds an invalid setting, `readSettingsView()` throws the store's `ConfigError` (value-free message); the page shows an error. A write in that state returns only the file's issues (mapped per D7: on the field for an invalid setting, form-level for syntax or a section that is not a table), the file untouched (existing store rule). Sources cannot be computed without a valid file, so patch refusals are not evaluated, and a write cannot repair the file, even one that sets the broken field: repair happens in the file itself (non-goal).

**D9. Test helper.** `@livespec/config/testing` gains `createTestConfigSettings({ argv?, env?, file?, platform? })` over `createMemoryConfigFileStore`, with data dir `/tmp/livespec-test`, so later changes test without files or a real environment.

**Units.** `fields.ts` (name, secret), `merge.ts` (`resolveSetting`), `load.ts` (`readProcessLayers`), `settings/view.ts` (pure: layers → `SettingsView`), `settings/patch.ts` (pure: `SettingsPatch` + current sources → `ConfigPatch` or issues), `settings/issues.ts` (pure: `ConfigIssue` → `SettingsIssue`), `settings/service.ts` (composition over the store).

## Risks / Trade-offs

- [A new secret field is added without `secret: true`] → the view would expose it. Mitigation: the field-table test pins the exact secret set; the spec says any secret field is redacted.
- [Env and argv parsed twice per process] → negligible (a dozen fields), and both use the same functions as start-up.
- [Typed patch, not strings] → the UI must coerce form strings; this keeps one validation path (the field schemas) and matches §1b, where remote arguments are Valibot-validated.
- [Concurrent writes] → last writer wins, unchanged from the store; the page is the only writer.

## Migration Plan

Additive API; no data or schema migration. Rollback is a revert.

## Open Questions

None.
