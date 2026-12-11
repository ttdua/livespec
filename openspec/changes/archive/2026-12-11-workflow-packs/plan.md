# Workflow Packs Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Add `@livespec/packs` (manifest, catalog, immutable versions, bundled `agent-skills`, pin resolution, list read, `PackSkills` adapter) and a pack switch guard on project settings.

**Architecture:** A new package with pure `domain/`, SQLite `store/`, `server/` service and `fakes/`/`testing/` entries. `@livespec/projects` defines the `WorkflowPackGuard` port and calls it in `changeSettings`; `@livespec/packs` implements it, so projects never imports packs. The composition root wires the migration, bundled install, guard and real `PackSkills`.

**Tech Stack:** Bun, TypeScript, Kysely on `bun:sqlite`, `Bun.YAML` (through an injected parser), `bun test`.

## Global Constraints

- Bun only; exact dependency versions; code, docs, commits in English; TDD (failing test first).
- Domain modules are pure: no clock, ids, IO. Time and ids come through `Clock`/`IdGenerator` ports; tracing through `Tracer`, logs through `Logger`.
- Only `apps/web` may import `@livespec/di`; `@livespec/packs` MUST NOT.
- Migration names: `<YYYYMMDDHHmm>_packs_<description>`, module `packs`.
- Follow `coding-standards`, `ddd-standards`; copy the structure of `packages/projects` (domain/store/server/fakes/testing).
- Gate for each task: `bun run typecheck && bun test <package>`; final: `bun run check`.

## Review Focus

- Install with identical content but a different source revision creates no version.
- Update whose new snapshot drops a referenced skill is refused, naming every missing skill, installing nothing.
- A manifest with several problems reports all of them, not the first.
- `workflowPack` patched to its current value while a holder exists succeeds; stale version beats the guard.
- Holder refusal wins over `pack-not-installed`; refused switch stores no history and publishes no event.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `CHECK_CATALOG` | new | `Readonly<Record<CheckName, readonly PhaseKind[]>>`, 12 entries as in spec | yes |
| `PackManifest` | new | `{ name: string; phases: readonly PackPhase[]; loops: Record<string, number>; limits: Record<string, number> }` | yes |
| `PackPhase` | new | `{ id: string; kind: PhaseKind; gate: "human"\|"self"\|"escalating"; checks: readonly CheckName[]; skills: Partial<Record<SessionRole, { required: readonly string[]; optional: readonly string[] }>>; subagents: readonly { role: SessionRole; mode: "auto"\|"always"; when?: readonly string[]; skills?: readonly string[]; advisory?: boolean }[]; fragments: Record<string, string> }` | yes |
| `loadManifest` | new | `(snapshot: Snapshot, codec: SkillCodec) => Result<LoadedPack, InvalidManifest>`; the manifest is the file `manifest.yaml` at the snapshot root (absent → issue at path `""`); skills are found with `discoverSkills(snapshot, codec)` from `@livespec/skills` (skill problems become issues at the skill path); `LoadedPack = { manifest: PackManifest; skills: readonly PackSkill[] }` | yes |
| `PackSourceSpec` | new | `SourceSpec \| { kind: "bundled" }` (stored as JSON in `workflow_pack.source`) | yes |
| `PackRecord` | new | `{ id: string; name: string; source: PackSourceSpec }` | yes |
| `InstallResult` | new | `{ pack: PackRecord; version: PackVersion; created: boolean }` | yes |
| `PackList` | new | `{ packs: readonly { pack: PackRecord; currentVersionId: string; versions: readonly { id; number; sourceRevision; installedAt: Date; phases: readonly { id; kind; gate }[] }[] }[]; holders: readonly Holder[] }` | yes |
| `PackSource` | new | `{ source: PackSourceSpec; snapshot: Snapshot }` (input of `install`) | yes |
| `ProjectLookup` | new | `{ workflowPackOf(id: ProjectId): Promise<string \| undefined> }` | no |
| `InvalidManifest` | new | `DomainError<"invalid-manifest"> & { details: { issues: readonly { path: string; message: string }[] } }` | yes |
| `breakingSkills` | new | `(current: PackManifest, next: readonly PackSkill[]) => readonly string[]` (referenced skills missing from `next`) | no |
| `PackRepository` | new | `{ findPack(id): Promise<PackRecord\|undefined>; list(): Promise<readonly PackRecord[]>; versions(packId): Promise<readonly PackVersion[]>; version(id: string): Promise<PackVersion\|undefined>; insertPack(p): Promise<void>; insertVersion(v): Promise<void> }` (no update/delete) | no |
| `PackVersion` | new | `{ id: string; packId: string; number: number; sourceRevision: string` (a null snapshot revision is stored as the content hash, as `sourceRevision` does in `@livespec/skills`)`; contentHash: string; manifest: PackManifest; skills: readonly PackSkill[]; installedAt: Date }` | yes |
| `Holder` | new | in `@livespec/projects`: `{ kind: "change"\|"shaping"; id: string; title?: string }`; `@livespec/packs` imports it | yes |
| `HolderSource` | new | in `@livespec/packs`: `{ holders(projectId: ProjectId): Promise<readonly Holder[]> }` | yes |
| `PacksService` | new | `{ install(src: PackSource): Async<InstallResult, "invalid-manifest">; update(packId): Async<InstallResult, "invalid-manifest"\|"pack-not-installed"\|"breaking-update"\|"source-unavailable">; resolvePin(projectId): Async<PackPin, "project-not-found"\|"pack-not-installed">; list(projectId?): Promise<PackList> }`; `PackPin = { packId; versionId; number }` | yes |
| `WorkflowPackGuard` | new | in `@livespec/projects`: `{ check(projectId: ProjectId, packId: string): Async<void, "pack-switch-refused"\|"pack-not-installed"> }`; refusal `details.holders: readonly Holder[]` | yes |
| `ProjectServiceDeps.packGuard` | modified | optional `WorkflowPackGuard` | no |
| `ProjectErrorCode` | modified | adds `"pack-switch-refused" \| "pack-not-installed"` | yes |
| `packsMigrations` | new | `ModuleMigrations` module `packs`; tables `workflow_pack(id pk, source text, name text)`, `workflow_pack_version(id pk, pack_id fk, number int, source_revision text, content_hash text, manifest text, skills text, installed_at int; unique(pack_id, number); index on (pack_id, content_hash), not unique)` | no |

---

## Task 1: Package scaffold and catalog — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:** Create `packages/packs/package.json`, `packages/packs/src/index.ts`, `packages/packs/src/domain/catalog.ts`, `packages/packs/src/domain/catalog.test.ts`, `packages/packs/src/fakes/index.ts`, `packages/packs/src/testing/index.ts`; Create `tests/repo/packs-entries.test.ts` (style of `skills-entries.test.ts`).

- [ ] **Step 1:** Copy `packages/sample` to `packages/packs`; name `@livespec/packs`, exports `.`, `./fakes`, `./testing`, dependencies `@livespec/contracts`, `@livespec/store`, `@livespec/skills` (all `workspace:*`) and `kysely` `0.29.9`; run `bun install`.
- [ ] **Step 2:** Write `catalog.test.ts`: `CHECK_CATALOG` equals the twelve checks and kinds from the spec (exact map in an `expect(...).toEqual`).
- [ ] **Step 3:** Run `bun test packages/packs` → FAIL (no catalog).
- [ ] **Step 4:** Implement `CHECK_CATALOG`, `CheckName`, `checkAllowedIn(name, kind)` in `domain/catalog.ts`; export from `src/index.ts`.
- [ ] **Step 5:** Add `tests/repo/packs-entries.test.ts` importing the root, `@livespec/packs/fakes` and `@livespec/packs/testing` entries; the existing di-guard test must pass for the new package; `bun test packages/packs tests/repo` → PASS.
- [ ] **Step 6:** Commit `feat(packs): scaffold package and core check catalog`.

---

## Task 2: Manifest, validation and loader — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:** Create `packages/packs/src/domain/manifest.ts`, `validate-manifest.ts`, `load-manifest.ts`, `breaking.ts` and a `.test.ts` for each in `packages/packs/src/domain/`.

**Interfaces:** Produces `PackManifest`, `PackPhase`, `InvalidManifest`, `loadManifest`, `breakingSkills` (see Contracts). Consumes `PHASE_KINDS`, `SESSION_ROLES`, `isOneOf` from `@livespec/contracts`, `CHECK_CATALOG`, `PackSkill` and `SnapshotFile` from `@livespec/skills`.

- [ ] **Step 1:** Tests in `validate-manifest.test.ts` named after the spec scenarios: valid manifest accepted; kind `deploy` + gate `maybe` → issues at `phases.1.kind` and `phases.1.gate`; unknown field `colour` → path `colour`; duplicate id → path of second `id`; role key `wizard` → `phases.0.skills.wizard`; negative loop → that entry's path; unknown check `lint-clean`; `build` phase with `spec-format` naming allowed kind `specify`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `validateManifest(input: unknown): Result<PackManifest, InvalidManifest>` with an issue collector (model it on `IssueCollector` in `packages/projects/src/domain/issues.ts`, but own copy; no cross-package import). Report every problem; strict on unknown fields.
- [ ] **Step 4:** Tests in `load-manifest.test.ts`: unparsable YAML → one issue at path `""`; skill `x` required but missing from snapshot → issue at that reference's path naming `x`; subagent-policy skill refs are checked too.
- [ ] **Step 5:** Implement `loadManifest(snapshot, codec)`: manifest text from `manifest.yaml`, `codec.parseYaml`; skills from `discoverSkills(snapshot, codec)` mapped to `PackSkill` in discovery order; a missing manifest file or a skill failure becomes issues. Use `bunSkillCodec` from `@livespec/skills/server` in production and tests.
- [ ] **Step 6:** Tests in `breaking.test.ts`: referenced skill missing → named; unreferenced missing → `[]`; all missing names returned. Implement `breakingSkills`.
- [ ] **Step 7:** `bun test packages/packs` → PASS. Commit `feat(packs): manifest validation, loader and breaking-update diff`.

---

## Task 3: Versions, persistence and fakes — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:** Create `packages/packs/src/store/migrations.ts`, `schema.ts`, `pack-repository.ts`, `index.ts`, `repositories.test.ts`; `packages/packs/src/fakes/repositories.ts`; `packages/packs/src/testing/repository-contract.ts`; `packages/packs/src/domain/content-hash.ts` (+ test); modify `src/index.ts`, `fakes/index.ts`, `testing/index.ts`.

**Interfaces:** Produces `PackRepository`, `PackVersion`, `PackRecord`, `packsMigrations`, `sqliteRepository`, `InMemoryPackRepository`, `describePackRepositoryContract`, `contentHash(manifest, skills, hash)` using an injected `sha256`.

- [ ] **Step 1:** Write the contract suite `describePackRepositoryContract(label, setup)` (model on `packages/projects/src/testing/repository-contract.ts`): insert and read pack/version, versions ordered by number, a second version with the same id or the same (pack, number) is refused and the stored version is unchanged; the same content hash may appear in two versions (revert); list returns packs.
- [ ] **Step 2:** Add `repositories.test.ts` running the suite on the in-memory and SQLite repositories (temporary store via `@livespec/store/testing`); add "versions survive restart" (close and reopen the store file).
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implement migration `202612170000_packs_create_tables` (tables per Contracts), the Kysely repository and the in-memory fake.
- [ ] **Step 5:** Test and implement `contentHash` (same manifest and skills → same hash, source revision excluded; any skill byte change → different hash).
- [ ] **Step 6:** `bun test packages/packs` → PASS. Commit `feat(packs): packs tables, repositories and content hash`.

---

## Task 4: Service — install, update, resolve, list — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:** Create `packages/packs/src/server/ports.ts` (`HolderSource`, `PackSource`, `ProjectLookup`), `deps.ts`, `packs-service.ts`, `test-support.ts` and `packs-service.test.ts`; `packages/packs/src/fakes/holder-source.ts`; `packages/packs/src/testing/holder-source-contract.ts`; modify the three `index.ts`.

**Interfaces:** Consumes `PackRepository`, `loadManifest`, `breakingSkills`, `contentHash`, `SourceFetcher` and `SkillCodec` (`@livespec/skills`), `Holder` (`@livespec/projects`), `Clock`, `IdGenerator`, `Logger`, `Tracer`, `traced` from `@livespec/contracts/app`, and `ProjectLookup` (the project service adapter lives in wiring). Produces `PacksService`, `createPacksService(deps)`, `InMemoryHolderSource`, `describeHolderSourceContract`.

- [ ] **Step 1:** Contract suite for `HolderSource` (project with no holders → `[]`; added holders returned) run against `InMemoryHolderSource`.
- [ ] **Step 2:** Service tests, one per spec scenario: first install → version 1; identical reinstall → same version, nothing added; different source revision + identical content → nothing; changed content → version 2, version 1 unchanged; update with kept skills → new version; update dropping referenced skill → `breaking-update` naming it, nothing stored; update dropping unreferenced skill → allowed; update of unknown pack → `pack-not-installed`; fetcher failure → `source-unavailable`; update of the `bundled` pack → `source-unavailable` (addition: it updates with the app); a revert to content of an older version creates the next version; resolve → highest version; unknown project; uninstalled pack; list returns packs with versions, current version and holders from every source; spans `packs.install|update|resolve|list` with pack id attribute; a failed update logs through a recording `Logger` with no secrets in the fields (recorders as in `packages/projects/src/server/test-support.ts`).
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implement `createPacksService`: install runs validation then content-hash comparison with the current version; update fetches via `SourceFetcher` using the pack's recorded source (`{kind:"git"|"folder"}` stored as JSON in `workflow_pack.source`, or `bundled` which is refused as `source-unavailable` since it updates with the app), checks `breakingSkills(current.manifest, next.skills)` before storing. Failures logged without secrets.
- [ ] **Step 5:** `bun test packages/packs` → PASS. Commit `feat(packs): install, update, pin resolution and list`.

---

## Task 5: Bundled agent-skills pack — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** Task 2, Task 4

**Files:** Create `packages/packs/bundled/agent-skills/manifest.yaml`, `packages/packs/bundled/agent-skills/skills/<name>/SKILL.md…` (vendored, with upstream `LICENSE`), `packages/packs/scripts/gen-bundled-packs.ts`, `packages/packs/src/bundled/bundled-files.ts` (generated), `packages/packs/src/bundled/agent-skills.ts` (decodes files, records the pinned commit `57d90c8b288b6d87787e6451f24af6e095ef4488` unless a newer pin is chosen at implementation), `packages/packs/src/bundled/install-bundled.ts` and tests; modify `src/index.ts`.

**Interfaces:** Produces `bundledAgentSkills(): Promise<PackSource>` and `installBundledPacks(service): Promise<void>`. The build embeds the files so the compiled binary needs no network (a generated TypeScript module `bundled-files.ts` holding the files as base64, produced by `scripts/gen-bundled-packs.ts` and checked by a test that regenerates and compares, so it works in `bun build --compile` with no runtime file access).

- [ ] **Step 1:** Vendor the skills the manifest references from the pinned commit (use `git archive` of the upstream repo at that commit; keep MIT `LICENSE`); write `manifest.yaml` from `~/Projects/oss/pi-livespec/src/packs/agent-skills.yaml` mapping: phases `define`(specify), `plan`, `build`, `review`, `ship` (drop `shape`, `close`, `decisions`, `init`, `outputs`, `redirects`, `requires`, `per`); gates Define `human`, Plan `escalating`, Build `self`, Review `self`, Ship `human`; checks restricted to catalog names (replace `done-maps-scenarios` by `coverage`); drop `subject` from subagent entries; `skills` under role `main`; `loops` `{ change_iterations: 5, review_rounds: 3, unit_attempts: 3, unit_rebuilds: 2, discovered_deps: 2, child_questions: 3 }` and `limits` `{ max_units: 8, max_capabilities: 3 }` from the pi-livespec file.
- [ ] **Step 2:** Tests: bundled pack loads and validates; every referenced skill exists in the snapshot; `installBundledPacks` twice on one database leaves one version.
- [ ] **Step 3:** Run → FAIL; implement the loader and installer; run → PASS.
- [ ] **Step 4:** Commit `feat(packs): bundled agent-skills pack`.

---

## Task 6: Pack skills adapter and switch guard — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Hard
**Blocked by:** Task 3, Task 4

**Files:** Create `packages/packs/src/server/pack-skills.ts`, `pack-skills.test.ts`, `workflow-pack-guard.ts`, `workflow-pack-guard.test.ts`; modify `packages/projects/src/server/ports.ts` (or a new `guard.ts`), `deps.ts`, `project-service.ts`, `domain/values.ts` (`ProjectErrorCode`, `Holder`), `packages/packs/package.json`, `index.ts`, `project-service.test.ts` (add guard scenarios), `domain/validate-settings.test.ts` only if the Project references wording is asserted; modify `packages/packs/src/index.ts`.

**Interfaces:** Consumes `PackRepository`, `HolderSource`, `Holder`, `WorkflowPackGuard` (from `@livespec/projects`; `@livespec/packs` gains the dependency `@livespec/projects` `workspace:*`, a workspace-internal dependency, run `bun install`). Produces `createPackSkills(repo): PackSkills`, `createWorkflowPackGuard({ repo, sources }): WorkflowPackGuard`; in projects `WorkflowPackGuard` and `ProjectServiceDeps.packGuard?`.

- [ ] **Step 1:** Adapter tests: required then optional in manifest order for a phase and role; unknown version → `not-found`; phase or role without skills → `[]`; `describePackSkillsContract` from `@livespec/skills/testing` passes with a stored version. Implement `createPackSkills`.
- [ ] **Step 2:** Guard tests: holder → `pack-switch-refused` with `details.holders` naming kind/id/title of every holder from every source; none → pass; uninstalled → `pack-not-installed`; holder wins when both apply. Implement the guard.
- [ ] **Step 3:** In `project-service.test.ts` add (with a fake guard): refused switch → settings version, history and events unchanged; allowed switch stored with `workflowPack` in `changed`; patch of `mode` only with a holder → succeeds; `workflowPack` patched to its current value → succeeds, nothing stored; stale expected version → `settings-conflict` even when a holder exists; fake guard returning `pack-not-installed` → refused, nothing stored.
- [ ] **Step 4:** Run → FAIL. Implement in `changeSettings`: after `findById`, run `changeProjectSettings` (version check first); if it is not `unchanged` and `patch.workflowPack` differs from the current value and `deps.packGuard` is set, `await packGuard.check(id, patch.workflowPack)` and return its error; then save. Add the two codes to `ProjectErrorCode`.
- [ ] **Step 5:** `bun test packages/projects packages/packs` → PASS. Commit `feat(packs): pack skills adapter and pack switch guard`.

---

## Task 7: Composition root — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Normal
**Blocked by:** Task 4, Task 5, Task 6

**Files:** Modify `apps/web/src/lib/server/composition/wire.ts` (+ the tokens file it uses), `apps/web/package.json` (add `@livespec/packs` `workspace:*`), the composition tests next to it; add `PacksToken`.

**Interfaces:** Consumes everything above. Adds `holderSources?: readonly HolderSource[]` to the wiring args (default `[]`).

- [ ] **Step 1:** Add composition tests: data directory from before the `packs` migrations builds, `workflow_pack_version` exists and the bundled pack is installed; container resolves the packs service; a project with default settings resolves a pin to `agent-skills`; with an injected holder source reporting a holder, changing `workflowPack` to another installed pack is refused with `pack-switch-refused`; the skill library's pack port returns the bundled pack's skills for a phase and role.
- [ ] **Step 2:** Run → FAIL. Wire in this order: add `packsMigrations` to the migration list; build the packs repository on the store; build the guard from that repository and the holder sources (it needs nothing else); pass it as `packGuard` to the project service; then build the packs service with `ProjectLookup` over the project service and run `installBundledPacks`; the tests install a second pack through the service with a fake `SourceFetcher`; replace `a.skills.pack ?? emptyPackSkills` with the adapter (explicit `a.skills.pack` override stays for tests) and remove the `@livespec/skills/fakes` import from production wiring.
- [ ] **Step 3:** Run the web composition tests → PASS.
- [ ] **Step 4:** Run `bun run check`; all steps pass.
- [ ] **Step 5:** Commit `feat(web): wire workflow packs, guard and pack skills`.

---

## Scenario → test

workflow-packs:
- Entries are importable → Task 1 repo test and `bun run check`
- Catalog matches the platform design → `catalog.test.ts`
- Valid manifest is accepted; Wrong role key is refused; Negative limit is refused → `validate-manifest.test.ts`
- Every invalid field is reported; Unknown field is refused; Duplicate phase id is refused → `validate-manifest.test.ts`
- Unknown check is refused; Check in a disallowed phase kind is refused → `validate-manifest.test.ts`
- Missing skill is refused; Unparsable YAML is refused → `load-manifest.test.ts`
- First install creates version 1; Stored versions cannot change → `repository-contract.ts` (both repositories)
- Identical reinstall creates nothing; Newer revision with identical content creates nothing; Changed content creates a new version → `packs-service.test.ts`
- Update adds a version; Update removing a referenced skill is breaking; Update dropping an unreferenced skill is allowed; Unknown pack is refused (update); Unreachable source fails → `packs-service.test.ts`
- Bundled pack loads and validates; Bundled pack is installed once → `bundled/*.test.ts`
- Current version is resolved; Unknown project is refused; Uninstalled pack is refused → `packs-service.test.ts`
- Fake passes the contract (HolderSource) → `holder-source-contract.ts` on the fake
- Switch is refused while a holder exists; Switch is allowed without holders; Several holders are all named; Uninstalled pack is refused (guard) → `workflow-pack-guard.test.ts`
- Packs, versions and holders in one call → `packs-service.test.ts` (list)
- Skills follow the manifest order; Unknown version is not found; Adapter passes the contract → `pack-skills.test.ts`
- Repositories pass the contract; Versions survive restart → `repositories.test.ts`
- Install is traced → `packs-service.test.ts` recording tracer

project-settings:
- Pack switch is refused while a holder exists; Pack switch without holders is stored; Other settings are not guarded; Uninstalled pack is refused; Unchanged pack is not guarded; Version conflict wins over the guard → `project-service.test.ts`
- Project references scenarios (existing, unchanged) → existing `validate-settings.test.ts`

composition-root:
- Bundled pack is installed and resolvable; Pack switch guard is wired; Data directory from before the packs migrations → web composition tests (Task 7)
- Existing scenarios of "Composition root" (Container from AppConfig with the `packs` migration and token) → the existing container test, updated in Task 7
