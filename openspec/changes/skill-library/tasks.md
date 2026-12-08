## 1. Skills package, pure domain and ports

Blocked by: none

- [x] 1.1 Scaffold `packages/skills` from `packages/sample` as `@livespec/skills` with entries `.`, `./server`, `./fakes` and `./testing`, and add it to the root `devDependencies`. Add the repo tests `tests/repo/skills-guard.test.ts` (`src/domain` imports only `@livespec/contracts`, `@livespec/model-pools` types and relative files; no `kysely`, `node:fs`, `Bun.`, `process.`) and `tests/repo/skills-entries.test.ts`
- [x] 1.2 Domain values (`src/domain/values.ts`): source spec, snapshot, skill, version, project setting, pinned skill, delivery item, warning, record, prepare request and result, and error codes
- [x] 1.3 Skill format (`src/domain/skill-format.ts`): front-matter parsing, name and description rules, file and size limits, and the `invalid-skill` details
- [x] 1.4 Content hash (`src/domain/content-hash.ts`): length-framed SHA-256 over sorted files, through an injected `SkillCodec` (`sha256`, `parseYaml`) so the domain stays pure
- [x] 1.5 Skill discovery (`src/domain/discover.ts`): every folder with a `SKILL.md` in a snapshot, including the root; all-or-nothing validation; `no-skills`
- [x] 1.6 Update diff (`src/domain/update-diff.ts`): added, updated, unchanged, orphaned and un-orphaned, plus `already-up-to-date`
- [x] 1.7 Setting validation (`src/domain/settings.ts`): `invalid-setting` for unknown roles and phase kinds and empty limits; enabled without limits is the default
- [x] 1.8 Skill-set resolution (`src/domain/resolve-set.ts`): disabled, role and phase limits, `shadowed-by-pack`, and stable order
- [x] 1.9 Delivery planning (`src/domain/delivery-plan.ts`): inline text blocks, link paths and exclude patterns per `project-dir` skill, and the item outcome from link results
- [x] 1.10 Ports (`src/ports.ts`): `SourceFetcher`, `Materialiser`, `SkillLinks`, `LinkExcludes`, `AgentSkillScanner` and `PackSkills`. Fakes (`src/fakes/`): `InMemoryPackSkills`, `emptyPackSkills`, `StaticSourceFetcher` and `StaticSkillScanner`. The `PackSkills` contract suite (`src/testing/pack-skills-contract.ts`) runs against the fake and `emptyPackSkills`

## 2. Skills store

Blocked by: 1

- [x] 2.1 `skillsMigrations` (`src/store/migrations.ts`, `src/store/schema.ts`), module `skills`, migration `202612110000_skills_create_tables`, with the tables of the spec scenario "Migrations create the tables"; migration test
- [x] 2.2 SQLite repository (`src/store/skills-repository.ts`) bound to a transaction: sources, skills, versions, files deduplicated by content hash, project settings, delivery records with items and warnings. A corrupt row read throws, naming the key
- [x] 2.3 Repository tests on a temporary store, covering file deduplication, version numbering, the settings default, and the delivery record round trip

## 3. Source fetchers

Blocked by: 1

- [x] 3.1 Folder fetcher (`src/adapters/fetch/folder.ts`): absolute path only, regular files only, skip links and `.git/`, size cap, `not-found`
- [x] 3.2 Git fetcher (`src/adapters/fetch/git.ts`): allowed schemes, ref validation (no leading `-`, no whitespace or control characters), shallow fetch of a ref into a temporary folder through repo-git's `CommandRunner`, revision from `HEAD`, temporary folder removed, error mapping; tests against a local fixture repository with `file:` allowed
- [x] 3.3 `createSourceFetcher` dispatching by kind (`src/adapters/fetch/index.ts`), exported from `./server`

## 4. File-system delivery adapters

Blocked by: 1

- [ ] 4.1 Materialiser (`src/adapters/materialiser.ts`): `<root>/v/<hash>/<name>/` written through a temporary folder and a rename, then made read-only (`0444` files, `0555` folders); reused when present and rewritten when missing
- [ ] 4.2 Skill links (`src/adapters/skill-links.ts`): directory check, `inspect` (free, ours, occupied, blocked by a symlinked or non-folder parent), and creating a symlink that returns `created`, `in-place`, `path-exists` or `link-failed`, never touching an existing path or writing through a symlinked parent
- [ ] 4.3 Agent skill scanner (`src/adapters/agent-skill-scanner.ts`): the six conventional folders from the given home and worktree, folder names and `SKILL.md` front-matter names, ignoring links into the skills root
- [ ] 4.4 `gitLinkExcludes(git: GitPort)` adapter (`src/adapters/link-excludes.ts`) over `GitPort.addExcludes`; test against `GitCli` and a fixture clone with a worktree
- [ ] 4.5 `bunSkillCodec` (`src/adapters/codec.ts`): SHA-256 through `Bun.CryptoHasher` and YAML through `Bun.YAML.parse`

## 5. Skill library service

Blocked by: 2, 3, 4

- [ ] 5.1 `createSkillLibrary(deps)` (`src/server/skill-library.ts`), split by area: `import-source.ts`, `update-source.ts`, `project-settings.ts`, `pin.ts`, `reuse.ts`, `deliver.ts`, `record.ts`, `prepare-session.ts` and `queries.ts` under `src/server/`. Source commands run one at a time through a serial chain; `prepareSession` runs one at a time per session id
- [ ] 5.2 Import and update (`source-exists` for a repeated source): fetch outside the transaction, discover, check names, write in one transaction; the source revision; tests for every import, update and orphan scenario using the folder fetcher and `StaticSourceFetcher`
- [ ] 5.3 Project settings: list with defaults, set, restore the default
- [ ] 5.4 `prepareSession`: reuse a stored record (a different method or worktree is `invalid-request`); otherwise read pack skills and validate them, resolve the set, pin it, store pack skill files, materialise, scan collisions, deliver per method (for `project-dir`, excludes before links; an exclude failure is `exclude-failed`), and store the record in one transaction. Covers the pinning, materialisation, flag (with `ScriptedAgentSession`), `project-dir` (with `GitCli` fixture), inline, collision and record scenarios
- [ ] 5.5 `deliveryFor` and the list queries (`listSources`, `listSkills`, `listVersions`)
- [ ] 5.6 Traced wrapper (`src/server/traced.ts`): spans `skills.<command>` with `error.code`, and a log of failed imports and updates

## 6. Composition root wiring

Blocked by: 5

- [ ] 6.1 `compose.ts`: add `skillsMigrations`; pass the skills root `<dataDir>/skills` and `home` to `wireApp`
- [ ] 6.2 `tokens.ts`: `SkillLibraryToken`; `AppDatabase` gains `SkillsTables`
- [ ] 6.3 `wire.ts`: bind the skill library from the store, `createSourceFetcher()`, the materialiser, the file-system scanner, `gitLinkExcludes` over `GitToken`, `emptyPackSkills`, and the `Clock`, `Logger` and `Tracer`; `AppAdapters.skills` takes the root, the home and optional fetcher, pack skills and scanner overrides
- [ ] 6.4 Update `tests/web/composition/wire.test.ts`, `forge-tokens.test.ts` and `compose.test.ts` for the new token, migrations and the scenario "Skill library service uses the app store and data dir"; run `bun run check`
