## 1. Field names and shared precedence

Blocked by: none

- [x] 1.1 Add tests in `packages/config/src/fields.test.ts` pinning each field's `name` and `secret` (eleven file-backed names, unique; only `_dsn` secret; `server.browser` has no name) and that the exported `SETTING_FIELDS` equals the table's names
- [x] 1.2 Add `name` and `secret` to `Field` in `packages/config/src/fields.ts`, plus the `SettingField` union and `SETTING_FIELDS` list
- [x] 1.3 Add tests in `packages/config/src/merge.test.ts` for `resolveSetting` (argv > env > file > default, source reported, unset default is `undefined` with source `default`); keep `load.test.ts` green
- [x] 1.4 Implement `resolveSetting` in `packages/config/src/merge.ts` and make `merge()` use it; extract `readProcessLayers(input)` from `packages/config/src/load.ts` (data dir, env layer, argv layer, issues) and use it in `loadAppConfig`

## 2. Settings view and write

Blocked by: 1

- [x] 2.1 Add tests in `packages/config/src/settings/view.test.ts` for `buildSettingsView` (defaults, env and argv read-only, file editable, relative path as written, `null` for unset, DSN redacted from file and env with no DSN text in `JSON.stringify`)
- [x] 2.2 Implement `packages/config/src/settings/view.ts` and the view types in `packages/config/src/settings/types.ts`
- [x] 2.3 Add tests in `packages/config/src/settings/patch.test.ts` and `issues.test.ts` for `toConfigPatch` (omitted untouched, `null` removes, empty secret is a no-op, read-only and unknown fields refused with the right field or form-level issue) and `toSettingsIssues` (field path → field name, `""`/section/unknown path → form-level with `config.toml:` message)
- [x] 2.4 Implement `packages/config/src/settings/patch.ts` and `packages/config/src/settings/issues.ts`
- [x] 2.5 Add tests in `packages/config/src/settings/service.test.ts` over `createMemoryConfigFileStore` for every scenario of the Settings view, Secrets in the settings view, Settings write, Secret write and Settings write issues requirements, including "the view follows a save" and "a malformed file fails the read"
- [x] 2.6 Implement `createConfigSettings` in `packages/config/src/settings/service.ts`

## 3. Public API, test helper and docs

Blocked by: 2

- [x] 3.1 Add a test in `packages/config/src/testing.test.ts` for `createTestConfigSettings` (env, argv and file inputs reach the view; writes reach the returned store)
- [x] 3.2 Implement `createTestConfigSettings` in `packages/config/src/testing.ts`; export the service and types from `packages/config/src/index.ts`
- [x] 3.3 Document the settings service, the field name table and the secret write rules in `packages/config/README.md`
- [x] 3.4 Run `bun run check`
