## 1. Package scaffold and catalog

Blocked by: none

- [x] 1.1 Create `packages/packs` from the `packages/sample` template (`@livespec/packs`, exports `.`, `./fakes`, `./testing`, exact dependencies; `@livespec/projects` is added in group 6) and run `bun install`
- [x] 1.2 Add the core check catalog (`domain/catalog.ts`) with its test (Catalog matches the platform design)
- [x] 1.3 Add `tests/repo/packs-entries.test.ts` (Entries are importable); the existing `@livespec/di` guard covers the new package

## 2. Manifest, validation and loader

Blocked by: 1

- [x] 2.1 Add manifest types and whole-input validation with dotted field paths: kinds, gates, shapes, unknown fields, duplicate phase ids (`domain/manifest.ts`, `domain/validate-manifest.ts`)
- [x] 2.2 Validate checks against the catalog and the phase kind of each phase
- [x] 2.3 Add the loader: injected YAML parser, root issue on unparsable YAML, skill references checked against the snapshot
- [x] 2.4 Add the breaking-update diff (referenced skills missing from a new snapshot) as a pure function

## 3. Versions, persistence and fakes

Blocked by: 1, 2

- [x] 3.1 Add the `packs` migration (`workflow_pack`, `workflow_pack_version`, insert-only) and the Kysely repository
- [x] 3.2 Add the in-memory repository and the shared repository contract suite in `@livespec/packs/testing`; run it against both
- [x] 3.3 Add the content identity (manifest + snapshot hash) used to skip identical installs

## 4. Service: install, update, resolve, list

Blocked by: 2, 3

- [x] 4.1 Add the `HolderSource` port, its in-memory fake and contract suite
- [x] 4.2 Add install (immutable versions, identical content creates nothing) and update from source via the `SourceFetcher` (`breaking-update`, `source-unavailable`, `pack-not-installed`)
- [x] 4.3 Add pin resolution from the project's `workflowPack` (`project-not-found`, `pack-not-installed`)
- [x] 4.4 Add the list read (packs, versions, current version, holders in one call)
- [x] 4.5 Wrap commands in `traced` spans `packs.install`, `packs.update`, `packs.resolve`, `packs.list`

## 5. Bundled agent-skills pack

Blocked by: 2, 4

- [x] 5.1 Vendor (generated `bundled-files.ts` so the compiled binary needs no file access) the pinned commit of addyosmani/agent-skills skills (MIT licence kept) and write the `agent-skills` manifest from pi-livespec's yaml, dropping `decisions` and `init`
- [x] 5.2 Add the bundled-pack installer, run at start; test load and validate, and install-once
- [x] 5.3 Add a test that every skill the manifest references exists in the snapshot

## 6. Pack skills adapter and switch guard

Blocked by: 3, 4

- [x] 6.1 Add the `PackSkills` adapter over stored versions; run `describePackSkillsContract` against it
- [x] 6.2 Add the `WorkflowPackGuard` implementation in `@livespec/packs` (holders from every source, `pack-switch-refused` naming them, `pack-not-installed`)
- [x] 6.3 Add the `WorkflowPackGuard` port and the optional dep in `@livespec/projects`, extend `ProjectErrorCode`, call the guard in `changeSettings` when `workflowPack` changes, and update the Project references wording in tests
- [x] 6.4 Test the guard scenarios in `project-settings` (holder, uninstalled, unchanged, stale version wins)

## 7. Composition root

Blocked by: 4, 5, 6

- [x] 7.1 Add the `packs` migrations to the composition root, install the bundled pack, bind the packs service, the holder sources (default empty, injectable) and the guard into the project service
- [x] 7.2 Replace `emptyPackSkills` with the real adapter and drop the `./fakes` import from production wiring
- [x] 7.3 Add composition tests: container resolves the packs service, bundled pin, guard refusal, data directory from before the `packs` migrations
- [x] 7.4 Run `bun run check`
