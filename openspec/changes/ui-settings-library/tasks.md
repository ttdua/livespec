## 1. Skill library: folder roots and every skill's versions

Blocked by: none

- [x] 1.1 `createSourceFetcher({ folderRoots })` resolves a folder path with `realpath` and refuses one outside every resolved root with `invalid-source` (design D6); tests for `/etc`, a link out of the roots and a folder inside
- [x] 1.2 `SkillLibrary.listAllVersions()` backed by one repository query grouping versions by skill name; query-count test
- [x] 1.3 Composition root passes `folderRoots: [home]` (plus dev roots, see group 5) to the fetcher

## 2. MCP library: secret origin and variable resolutions

Blocked by: none

- [x] 2.1 `SecretSource.get` returns `{ value, origin }`; update `envThenKeychain`, `InMemorySecretSource` (origin `environment` unless given) and the contract suite
- [x] 2.2 `mcplibrary` migration adds nullable `mcp_servers.check_variables`; repository reads a null column as `[]`
- [x] 2.3 Check records `variables: [{ name, resolution }]` in declaration order for every outcome; `missing-variable` marks missing names `missing`; tests for the modified scenarios

## 3. Settings feature server side

Blocked by: 1, 2

- [ ] 3.1 Bind the config settings service (`createConfigSettings`) and the `SpecInit` port (`unavailableSpecInit`) in the composition root; `SpecInit` port and in-memory fake in `features/settings/server/spec-init.ts`
- [ ] 3.2 Valibot schemas in `features/settings/schemas/` for every remote argument and form (project id, source spec, server definition, skill setting, opt-in, denial, pack switch, app config fields, app settings)
- [ ] 3.3 Page view services in `features/settings/server/` (`skillLibraryView`, `mcpLibraryView`, `projectSettingsView`, `appConfigView`) with a fixed number of service calls; error-code messages in `features/settings/domain/messages.ts`
- [ ] 3.4 Remote files `app-config`, `app-settings` (with `query.live` version), `skills`, `mcp`, `project-settings` per design D1–D5; each edit `.set`s its page query

## 4. Settings pages UI

Blocked by: 3

- [ ] 4.1 Routes `/settings` (tabs in `?tab=`) and `/projects/[project]/settings`; `Settings` links on the home page and in `ProjectHeader`
- [ ] 4.2 App tab: config form (`_dsn` Set/Not set, Clear DSN, read-only "Set by …", field issues, restart notice, unreadable file message) and app settings form with live refresh
- [ ] 4.3 Skills tab: sources, import form, update result, skill versions
- [ ] 4.4 MCP servers tab: server list, add/edit form with stored-text hint and `LIVESPEC_*` warning, remove with confirmation, check result with variable resolutions
- [ ] 4.5 Project settings sections: workflow pack switch with holders, skill state, MCP opt-in, runtime tools with flag hint and denials, maintenance with "Init specs"

## 5. Dev fixture seeding for settings

Blocked by: 3

- [ ] 5.1 Dev adapters gain optional `holderSources`, `mcpLibrary` (probe, secret source), `skillFolderRoots`, `specInit` and settings service call counters; `adapters-none` omits them
- [ ] 5.2 `seedSettings` fixture command: `fixture-pack`, a holder for a seeded project, skill fixture folders, MCP servers `docs` and `wiki`, runtime report for agent `pi`; `resetFixture` clears them; options for 1 vs 20 rows
- [ ] 5.3 `tests/journeys/support/seed.ts` exposes `seedSettings`; `tests/repo/journeys-check.ts` allows it

## 6. Technical checks

Blocked by: 4, 5

- [ ] 6.1 Playwright request-count checks for the Skills, MCP servers and project settings pages (1 vs 20 rows) and the single-request edit
- [ ] 6.2 Playwright: DSN never in any response body; app settings change from another context shows live; unknown project settings 404
- [ ] 6.3 Remote trace test names `remote:…/settings/remote/…` spans

## 7. User journeys

Blocked by: 4, 5

- [ ] 7.1 One journey per user scenario of `specs/ui-settings-library/spec.md` (matrix in plan.md), titled `<Requirement> / <Scenario>`
- [ ] 7.2 Record with `bun run test:journeys`, replay with `bun run test:journeys:replay`, commit `.e2e/cache/` with the journeys

## 8. Full gate

Blocked by: 1, 2, 3, 4, 5, 6, 7

- [ ] 8.1 `bun run check`, `bun run test:e2e` and `bun run test:journeys:replay` pass
