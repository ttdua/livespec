# Skill Library Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (skill-library, composition-root) and `design.md`.

**Goal:** Build the app-level skill library (import from a git repository or a local folder, immutable versions,
update from source, per-project settings) and the per-session skill set: pinned, materialised
read-only and delivered by `flag`, `project-dir` or `inline`, with collision warnings and delivery
records. Wire it in the composition root.

**Architecture:** A new package `@livespec/skills` with these parts:

| Folder | Holds |
|---|---|
| `domain/` | Pure: format, hash, discovery, update diff, settings, set resolution, delivery planning |
| `store/` | `skills` migrations and the SQLite repository |
| `adapters/` | Fetchers, materialiser, links, scanner, git link excludes |
| `server/` | The service, split by command, and the traced wrapper |
| `fakes/`, `testing/` | Fakes and contract suites |

The web composition root migrates the `skills` set and binds `SkillLibraryToken`.

**Tech Stack:** Bun 1.4.5 (`Bun.YAML`, `Bun.CryptoHasher`),
TypeScript strict, Kysely 0.29.9 on `bun:sqlite`, `bun:test`, system `git` through
`@livespec/repo-git`'s `CommandRunner`.

## Global Constraints

- **Bun and packages.** Bun only, with exact pins. `package.json` has
  `"license": "SEE LICENSE IN LICENSE.md"`, `"private": true` and `"type": "module"`. There are no
  new third-party dependencies; `kysely` is `0.29.9`. Workspace deps are `@livespec/contracts`,
  `@livespec/store`, `@livespec/model-pools` (root entry, for the `SkillDelivery` type) and
  `@livespec/repo-git`.
- **Domain purity.** `src/domain/` imports only `@livespec/contracts`, `@livespec/model-pools`
  (types) and relative domain files. It uses no `Date.now()`, `new Date()`, `Math.random()`,
  `Bun.` or `process.`.
- **Package boundaries.** `packages/*` never import `@livespec/di`. No module reads `process.env`;
  `home` and the data dir come from the composition root.
- **Errors.** Business outcomes are `Result` with `DomainError`. Only defects throw, for example a
  corrupt row.
- **Transactions.** Service writes use `transact` from `@livespec/store` over
  `Kysely<OutboxTables & SkillsTables>`. The repository is built on `uow.trx`, cast to
  `Kysely<SkillsTables>` in one `reposFor` helper, as `packages/inputs/src/server/deps.ts` does.
- **Test files on read-only folders.** Every test that materialises calls `makeWritable(dir)`
  (`chmod -R u+w`) before removing its temp folder. Permission assertions are skipped when
  `process.getuid?.() === 0`.
- **Migration.** Module `skills`, migration `202612110000_skills_create_tables`.
- **Constants.**

  | Name | Value |
  |---|---|
  | `MAX_SKILL_FILES` | `500` |
  | `MAX_SKILL_BYTES` | `5 * 1024 * 1024` |
  | `MAX_SOURCE_BYTES` | `30 * 1024 * 1024` (regular files read from one source) |
  | `MAX_SOURCE_FILES` | `10_000` (regular files read from one source) |
  | `MAX_NAME_LENGTH` | `64` |
  | `MAX_DESCRIPTION_LENGTH` | `1024` |
  | `NAME_PATTERN` | `/^[a-z0-9]+(-[a-z0-9]+)*$/` |
  | Default allowed schemes | `["https:"]` |
  | `LINK_DIRS` | `[".agents/skills", ".claude/skills"]` |
  | Scanner folders under home | `.pi/agent/skills`, `.agents/skills`, `.claude/skills` |
  | Scanner folders under worktree | `.pi/skills`, `.agents/skills`, `.claude/skills` |
  | Materialised path | `<root>/v/<contentHash>/<name>`, files `0o444`, folders `0o555` |

- **Gate.** `bun run check` passes at the end of every task.

## Review Focus

1. **A `SKILL.md` with Windows line endings or a BOM.**
   - Expected: the front matter still parses, and the hash covers the raw bytes unchanged.
   - Test (Task 1): `skill-format.test.ts` "parses front matter with CRLF and BOM".
2. **Two skills of one source that share a name.** For example, `a/SKILL.md` and
   `b/SKILL.md` both declare `name: x`.
   - Expected: `invalid-skill` naming both paths, nothing stored.
   - Test (Task 1): `discover.test.ts` "duplicate names in one source are invalid".
3. **A worktree folder `.agents/skills` that is itself a symlink or a file.**
   - Expected: no write through it. The links are `path-exists` or `link-failed` and recorded.
   - Test (Task 4): `skill-links.test.ts` "parent path that is a file yields link-failed".
4. **Concurrent `prepareSession` calls for the same session id.**
   - Expected: one record. Both callers get equal results.
   - Test (Task 5): `prepare-session.test.ts` "concurrent prepare of one session stores one record".
5. **A materialised folder left half-written after a crash** (a temp folder present).
   - Expected: the next materialise writes a fresh temp folder and renames it. Stale temp folders
     never become the target.
   - Test (Task 4): `materialiser.test.ts` "stale temp folder does not block materialise".

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `SourceSpec` | new | `{ kind: "git"; url: string; ref: string } \| { kind: "folder"; path: string }` | yes |
| `SnapshotFile` | new | `Readonly<{ path: string; bytes: Uint8Array }>`; `path` is POSIX, relative, with no `..` | yes |
| `Snapshot` | new | `Readonly<{ revision: string \| null; files: readonly SnapshotFile[] }>`; `revision` is the commit sha for git, otherwise `null`, and the service then uses the content hash | yes |
| `FetchErrorCode` | new | `"unreachable" \| "not-found" \| "too-large" \| "invalid-source"` | yes |
| `ParsedSkill` | new | `Readonly<{ name: string; description: string; dir: string; files: readonly SnapshotFile[]; contentHash: string }>`; `files` are relative to `dir` | yes |
| `SkillIssue`, `InvalidSkill` | new | `{ path: string; message: string }`; `DomainError<"invalid-skill"> & { details: { issues: readonly SkillIssue[] } }` | yes |
| `SkillCodec` | new | `Readonly<{ sha256(bytes: Uint8Array): string /* lower-case hex */; parseYaml(text: string): unknown /* throws on invalid YAML */ }>`; injected so the domain stays free of `Bun.` | yes |
| `contentHash` | new | `(files: readonly SnapshotFile[], codec: SkillCodec) => string`; frames each file sorted by path as u32be(pathLen) path u32be(byteLen) bytes | yes |
| `parseSkill` | new | `(dir: string, files: readonly SnapshotFile[], codec: SkillCodec) => Result<ParsedSkill, InvalidSkill>` | yes |
| `discoverSkills` | new | `(snapshot: Snapshot, codec: SkillCodec) => Result<readonly ParsedSkill[], InvalidSkill \| DomainError<"no-skills">>` | yes |
| `SkillKind` | new | `"shared" \| "workflow"` | yes |
| `SourceRecord` | new | `Readonly<{ id: number; spec: SourceSpec; revision: string; fetchedAt: Date }>` | yes |
| `SkillRecord` | new | `Readonly<{ name: string; description: string; kind: "shared"; sourceId: number; latestVersion: number; orphaned: boolean }>` | yes |
| `SkillVersion` | new | `Readonly<{ name: string; version: number; contentHash: string; revision: string; fetchedAt: Date }>` | yes |
| `UpdateDiff` | new | `Readonly<{ added: readonly string[]; updated: readonly string[]; unchanged: readonly string[]; orphaned: readonly string[]; restored: readonly string[] }>` | yes |
| `UpdateResult` | new | `UpdateDiff & { status: "updated" \| "already-up-to-date" }`; `already-up-to-date` only when `added`, `updated`, `orphaned` and `restored` are all empty | yes |
| `diffUpdate` | new | `(current: readonly { name: string; latestHash: string; orphaned: boolean }[], fetched: readonly ParsedSkill[]) => UpdateDiff` | yes |
| `ProjectSkillSetting` | new | `Readonly<{ name: string; enabled: boolean; roles: readonly SessionRole[] \| null; phaseKinds: readonly PhaseKind[] \| null }>` | yes |
| `SettingInput` | new | `{ enabled: boolean; roles?: readonly string[] \| null; phaseKinds?: readonly string[] \| null }` | yes |
| `validateSetting` | new | `(name: string, input: SettingInput, known: ReadonlySet<string>) => Result<ProjectSkillSetting \| "default", DomainError<"invalid-setting">>` | yes |
| `PackSkill` | new | `Readonly<{ name: string; description: string; files: readonly SnapshotFile[] }>` | yes |
| `PackSkills` | new (port) | `{ skillsFor(q: { packVersionId: string; phaseId: string; role: SessionRole }): Async<readonly PackSkill[], "not-found"> }` | yes |
| `SetCandidate` | new | `Readonly<{ name: string; kind: SkillKind; version: number \| null; contentHash: string }>` | yes |
| `ResolvedSet` | new | `Readonly<{ skills: readonly SetCandidate[]; shadowed: readonly SetCandidate[] }>` | yes |
| `resolveSkillSet` | new | `(q: { pack: readonly SetCandidate[]; shared: readonly SetCandidate[]; settings: readonly ProjectSkillSetting[]; role: SessionRole; phaseKind?: PhaseKind }) => ResolvedSet` | yes |
| `ItemOutcome` | new | `"delivered" \| "not-delivered"` | yes |
| `ItemReason` | new | `"shadowed-by-pack" \| "path-exists" \| "link-failed"` | yes |
| `DeliveryItem` | new | `Readonly<{ position: number; name: string; kind: SkillKind; version: number \| null; contentHash: string; path: string \| null; outcome: ItemOutcome; reason: ItemReason \| null }>` | yes |
| `DeliveryWarning` | new | `Readonly<{ code: "skill-collision" \| "path-exists" \| "link-failed"; skill: string; path?: string /* relative to the worktree, e.g. `.claude/skills/a` */ }>` | yes |
| `DeliveryRecord` | new | `Readonly<{ sessionId: SessionId; projectId: ProjectId; agentId: AgentId; role: SessionRole; phaseKind: PhaseKind \| null; packVersionId: string \| null; method: SkillDelivery; worktreeDir: string \| null; createdAt: Date; items: readonly DeliveryItem[]; warnings: readonly DeliveryWarning[] }>` | yes |
| `PrepareRequest` | new | `Readonly<{ sessionId: SessionId; projectId: ProjectId; agentId: AgentId; role: SessionRole; phaseKind?: PhaseKind; pack?: { versionId: string; phaseId: string }; delivery: SkillDelivery; worktreeDir?: string }>` | yes |
| `SkillLinkSpec` | new | `Readonly<{ skill: string; linkPath: string; target: string; excludePattern: string }>`; `linkPath` is absolute; `excludePattern` is `/<dir>/<name>` | yes |
| `PreparedSession` | new | `Readonly<{ record: DeliveryRecord; skillPaths: readonly string[]; links: readonly SkillLinkSpec[]; inlineText: string }>`; fields not used by the method are empty | yes |
| `inlineBlock` | new | `(name: string, skillMd: string, omittedFiles: number) => string` → `<skill name="${name}">\n${skillMd}\n</skill>`, plus the line `(${n} supporting file(s) not included)` before `</skill>` when `n > 0`; blocks are joined with `\n\n` | yes |
| `planLinks` | new | `(worktreeDir: string, skills: readonly { name: string; target: string }[]) => readonly SkillLinkSpec[]` (two per skill, `LINK_DIRS` order) | yes |
| `LinkResult` | new | `"created" \| "in-place" \| "path-exists" \| "link-failed"` | yes |
| `itemOutcome` | new | `(results: readonly LinkResult[]) => { outcome: ItemOutcome; reason: ItemReason \| null }`; delivered if any result is `created` or `in-place`; otherwise not delivered with the first failing reason | yes |
| `SourceFetcher` | new (port) | `{ fetch(spec: SourceSpec): Async<Snapshot, FetchErrorCode> }` | yes |
| `Materialiser` | new (port) | `{ ensure(v: { name: string; contentHash: string; files: readonly SnapshotFile[] }): Promise<string> }` returns the absolute folder | yes |
| `LinkState` | new | `"free" \| "ours" \| "occupied" \| "blocked"`; `blocked` means a parent component is a symlink or not a folder | yes |
| `SkillLinks` | new (port) | `{ isDirectory(path: string): Promise<boolean>; inspect(spec: SkillLinkSpec): Promise<LinkState>; link(spec: SkillLinkSpec): Promise<LinkResult> }`; `link` re-checks the parents and never writes through a symlinked parent | yes |
| `LinkExcludes` | new (port) | `{ add(worktreeDir: string, patterns: readonly string[]): Async<void, "failed"> }` | yes |
| `AgentSkillScanner` | new (port) | `{ names(q: { worktreeDir?: string }): Promise<ReadonlySet<string>> }` | yes |
| `SkillLibraryErrorCode` | new | `FetchErrorCode \| "no-skills" \| "invalid-skill" \| "name-taken" \| "source-exists" \| "source-not-found" \| "invalid-setting" \| "skill-not-found" \| "pack-not-found" \| "invalid-request" \| "exclude-failed" \| "not-found"` | yes |
| `SkillLibrary` | new | `{ importSource(spec: SourceSpec): Async<{ source: SourceRecord; skills: readonly string[] }, ImportErrorCode>; updateSource(id: number): Async<UpdateResult, ImportErrorCode \| "source-not-found">; listSources(): Promise<readonly SourceRecord[]>; listSkills(): Promise<readonly SkillRecord[]>; listVersions(name: string): Async<readonly SkillVersion[], "skill-not-found">; projectSkills(projectId: ProjectId): Promise<readonly ProjectSkillSetting[]>; setProjectSkill(projectId: ProjectId, name: string, input: SettingInput): Async<ProjectSkillSetting, "invalid-setting">; prepareSession(req: PrepareRequest): Async<PreparedSession, "pack-not-found" \| "invalid-skill" \| "invalid-request" \| "exclude-failed">; deliveryFor(sessionId: SessionId): Async<DeliveryRecord, "not-found"> }` | yes |
| `ImportErrorCode` | new | `FetchErrorCode \| "no-skills" \| "invalid-skill" \| "name-taken" \| "source-exists"` (`updateSource` never returns `source-exists`) | yes |
| `SkillLibraryDeps` | new | `{ db: Kysely<OutboxTables & SkillsTables>; fetcher: SourceFetcher; materialiser: Materialiser; links: SkillLinks; excludes: LinkExcludes; scanner: AgentSkillScanner; pack: PackSkills; codec: SkillCodec; clock: Clock; logger: Logger; tracer: Tracer }` | yes |
| `createSkillLibrary` | new (`./server`) | `(deps: SkillLibraryDeps) => SkillLibrary` | yes |
| `SkillsTables` | new | `skill_sources (id integer pk autoincrement, spec text JSON, revision text, fetched_at text)`; `skills (name text pk, description text, source_id integer → skill_sources, latest_version integer, orphaned integer)`; `skill_versions (name text → skills, version integer, content_hash text, revision text, fetched_at text, pk(name, version))`; `skill_files (content_hash text, path text, bytes blob, pk(content_hash, path))`; `project_skill_settings (project_id text, name text, enabled integer, roles text JSON null, phase_kinds text JSON null, pk(project_id, name))`; `skill_deliveries (session_id text pk, project_id, agent_id, role, phase_kind null, pack_version_id null, method, worktree_dir null, created_at)`; `skill_delivery_items (session_id → skill_deliveries, position integer, name, kind, version integer null, content_hash, path null, outcome, reason null, pk(session_id, position))`; `skill_delivery_warnings (session_id, seq integer, code, skill, path null, pk(session_id, seq))` | yes |
| `skillsMigrations` | new | `ModuleMigrations` `{ module: "skills", migrations: { "202612110000_skills_create_tables": … } }` | yes |
| `createSourceFetcher` | new (`./server`) | `(opts?: { allowedSchemes?: readonly string[]; runner?: CommandRunner; tempDir?: string }) => SourceFetcher` | yes |
| `createMaterialiser` | new (`./server`) | `(root: string) => Materialiser` | yes |
| `fsSkillLinks` | new (`./server`) | `() => SkillLinks` | yes |
| `fsAgentSkillScanner` | new (`./server`) | `(opts: { home: string; skillsRoot: string; codec: SkillCodec }) => AgentSkillScanner`; follows symlinks with `stat`, ignores entries whose real path is under `skillsRoot` | yes |
| `gitLinkExcludes` | new (`./server`) | `(git: GitPort) => LinkExcludes` (maps every git error to `failed`) | yes |
| `bunSkillCodec` | new (`./server`) | `SkillCodec` over `Bun.CryptoHasher("sha256")` and `Bun.YAML.parse` | yes |
| `InMemoryPackSkills`, `emptyPackSkills` | new (`./fakes`) | `new InMemoryPackSkills(packs: Record<string, Record<string /*phaseId*/, Partial<Record<SessionRole, readonly PackSkill[]>>>>)`; `emptyPackSkills: PackSkills` (`ok([])`) | yes |
| `StaticSourceFetcher`, `StaticSkillScanner` | new (`./fakes`) | `new StaticSourceFetcher()` with `set(spec: SourceSpec, r: Result<Snapshot, DomainError<FetchErrorCode>>)`, keyed by `JSON.stringify(spec)`; `new StaticSkillScanner(names: readonly string[])` | yes |
| `describePackSkillsContract` | new (`./testing`) | `(label: string, setup: () => { pack: PackSkills; known: { versionId: string; phaseId: string; role: SessionRole; names: readonly string[] } \| null })` | yes |
| Span names | new | `skills.importSource`, `skills.updateSource`, `skills.setProjectSkill`, `skills.prepareSession`; attributes `source.kind`, `session.id`, `error.code` | yes |
| `AppDatabase` | modified (web) | `… & SkillsTables` | no |
| `SkillLibraryToken` | new (web) | `token<SkillLibrary>("SkillLibrary")` | no |
| `AppAdapters` | modified (web) | adds `skills: { root: string; home: string; fetcher?: SourceFetcher; pack?: PackSkills; scanner?: AgentSkillScanner }` | no |

`public` means exported from a package entry (`.`, `./server`, `./fakes`, `./testing`) or bound in
the composition root. Internal units, which are not in the table:
- `SkillsRepository`: the return type of `skillsRepository(db: Kysely<SkillsTables>)`, with the
  methods listed in Task 2.
- `deliverFlag`, `deliverProjectDir`, `deliverInline`, `reuseSession`, `pinSet` and
  `buildRecord`: per-unit functions in `src/server/`, shapes in Task 5.
- `serial.ts`: a copy of model-pools' `createSerial`, which that package does not export. It also
  gets a keyed variant `createKeyedSerial()` for the per-session chain.

---

## Task 1: Skills package, pure domain and ports — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create:
  - `packages/skills/package.json`
  - `packages/skills/src/{index.ts,ports.ts}`
  - `packages/skills/src/domain/{values,skill-format,content-hash,discover,update-diff,settings,resolve-set,delivery-plan}.ts` with a `.test.ts` beside each
  - `packages/skills/src/server/index.ts` (empty for now)
  - `packages/skills/src/fakes/{index,pack-skills,source-fetcher,skill-scanner}.ts`
  - `packages/skills/src/testing/{index,pack-skills-contract,test-codec}.ts`
  - `packages/skills/src/fakes/pack-skills.test.ts`
  - `tests/repo/skills-guard.test.ts`, `tests/repo/skills-entries.test.ts`
- Modify: root `package.json` (`devDependencies` gains `"@livespec/skills": "workspace:*"`), `bun.lock` (through `bun install`)

**Interfaces:**
- Produces every domain and port contract above, down to `itemOutcome`, plus `SourceFetcher`,
  `Materialiser`, `SkillLinks`, `LinkExcludes`, `AgentSkillScanner`, `PackSkills` and the fakes.
  Domain tests import `testCodec` from `src/testing/test-codec.ts` (`Bun.CryptoHasher` and
  `Bun.YAML.parse`); the guard skips only `*.test.ts`.

- [ ] **Step 1: Scaffold the package.** Copy `packages/sample` to `@livespec/skills` with the four
  `exports` and the deps from Global Constraints. Add it to the root `devDependencies`. Run
  `bun install`.
- [ ] **Step 2: Write the repo tests.**
  - `skills-guard.test.ts`, modelled on `tests/repo/model-pools-guard.test.ts`, checks:
    - the domain allow-list;
    - the impure patterns;
    - the root entry has no `kysely`, `node:fs`, `./server`.
  - `skills-entries.test.ts` checks that the four entries import.
  - Run `bun test tests/repo/skills-` and expect them to PASS on the scaffold.
- [ ] **Step 3: Write the failing tests for `skill-format.test.ts`.** Cover these cases:
  - "Valid skill is accepted": `code-review`, two files, a 64-char hex hash.
  - "Invalid name is rejected": `Code_Review` gives `invalid-skill` with an issue path ending in
    `name`.
  - "Oversized skill is rejected": a 5 MiB + 1 file gives an issue mentioning `5 MiB`.
  - 501 files are rejected.
  - "Missing front matter is invalid".
  - "Name comes from the front matter": folder `review`, name `code-review`.
  - An empty description, and a description of 1025 chars, are invalid.
  - "parses front matter with CRLF and BOM".
  - A file path that is absolute, holds a `..`, a backslash, a NUL or an empty segment is
    `invalid-skill` (pack skills reach the materialiser through this check).
  - Front matter over 64 KiB, or a non-string `name` or `description`, is `invalid-skill`.
- [ ] **Step 4: Implement `parseSkill`.** Strip a UTF-8 BOM, split the `---` front matter (CRLF or
  LF), and parse it with `codec.parseYaml`. A throw or a non-object result is `invalid-skill` on
  the front matter. Then run the tests and expect PASS.
- [ ] **Step 5: Write the failing tests for `content-hash.test.ts`.** Cover these cases:
  - the same files in a different order give an equal hash; paths sort by UTF-8 bytes;
  - moving a byte between path and content changes the hash (the framing);
  - "Hash ignores the source": the same files built as two snapshot arrays give an equal hash.
- [ ] **Step 6: Implement `contentHash`.** Run the tests and expect PASS.
- [ ] **Step 7: Write the failing tests for `discover.test.ts`.** Cover these cases:
  - a root `SKILL.md` is one skill with `dir` `""`;
  - `a/SKILL.md` and `nested/b/SKILL.md` give two skills, and the files of `a` exclude `nested/…`;
  - one invalid skill fails with the issue path `b/SKILL.md`;
  - no `SKILL.md` gives `no-skills`;
  - "duplicate names in one source are invalid".
  A nested skill folder inside another skill's folder belongs to the nested skill only.
- [ ] **Step 8: Implement `discoverSkills`.** Run the tests and expect PASS.
- [ ] **Step 9: Write the failing tests for `update-diff.test.ts`.** Cover these cases:
  - changed, unchanged, new and missing skills;
  - a skill that was orphaned and is back unchanged goes to `restored`, not `updated`;
  - a skill that was orphaned and is back changed goes to `updated` and `restored`.
- [ ] **Step 10: Implement `diffUpdate`.** Run the tests and expect PASS.
- [ ] **Step 11: Write the failing tests for `settings.test.ts`.** Cover these cases:
  - `designer` and an unknown phase kind give `invalid-setting`;
  - `[]` gives `invalid-setting`;
  - an unknown name gives `invalid-setting`;
  - `{ enabled: true }` gives `"default"`.
- [ ] **Step 12: Implement `validateSetting`.** Use `isOneOf(SESSION_ROLES, …)` and
  `isOneOf(PHASE_KINDS, …)`. Run the tests and expect PASS.
- [ ] **Step 13: Write the failing tests for `resolve-set.test.ts`.** Cover these scenarios and
  cases:
  - "Pack skills come first";
  - disabled;
  - the role limit;
  - "Phase limit" (`build` with phase kind `build`, `review` and no phase kind);
  - "Pack skill shadows a shared skill".
- [ ] **Step 14: Implement `resolveSkillSet`.** Run the tests and expect PASS.
- [ ] **Step 15: Write the failing tests for `delivery-plan.test.ts`.** Cover these cases:
  - `planLinks("/w", [{ name: "a", target: "/r/v/h/a" }])` gives
    `/w/.agents/skills/a` → `/.agents/skills/a`, then `/w/.claude/skills/a` → `/.claude/skills/a`;
  - `inlineBlock` with 0 and 1 omitted files;
  - `itemOutcome` for `["created", "path-exists"]` gives delivered;
  - `itemOutcome` for `["path-exists", "link-failed"]` gives not delivered with reason
    `path-exists`.
- [ ] **Step 16: Implement `delivery-plan.ts`.** Run the tests and expect PASS.
- [ ] **Step 17: Write the ports and fakes.**
  - Write `src/ports.ts`.
  - Write the fakes and `describePackSkillsContract`. The contract cases are: a known query lists
    names in order; an unknown version gives `not-found`; a known version with a phase or role
    without skills gives `[]`.
  - `pack-skills.test.ts` runs the contract against `InMemoryPackSkills`, and against
    `emptyPackSkills` with `known: null`, which skips the known-version cases.
  - Covers the scenario "Fake passes the contract".
- [ ] **Step 18: Verify and commit.** Run `bun run check` and expect PASS. Commit
  `feat(skills): skill format, hashing, set resolution and delivery planning`.

---

## Task 2: Skills store — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/skills/src/store/{schema,migrations,skills-repository,index}.ts` and
  `packages/skills/src/store/{migrations,skills-repository}.test.ts`
- Modify: `packages/skills/src/server/index.ts` (export `skillsMigrations`, `SkillsTables`)

**Interfaces:**
- Consumes: domain values (Task 1).
- Produces: `SkillsTables` and `skillsMigrations`, plus `skillsRepository(db: Kysely<SkillsTables>)`.
  The repository has these methods:
  - `insertSource(spec, revision, at): Promise<number>`
  - `findSource(id)`, `listSources()`
  - `setSourceRevision(id, revision, at)`
  - `findSkill(name)`, `listSkills()`, `listSkillsOfSource(id)`
  - `insertSkill(rec)`
  - `addVersion(name, v: { contentHash, revision, at }): Promise<number>` (the next number)
  - `setOrphaned(name, flag)`
  - `listVersions(name)`, `latestVersions(): Promise<readonly { name; version; contentHash }[]>`
  - `putFiles(contentHash, files)`, which is idempotent
  - `readFiles(contentHash): Promise<readonly SnapshotFile[]>`
  - `settings(projectId)`, `putSetting(projectId, s)`, `deleteSetting(projectId, name)`
  - `findDelivery(sessionId)`, `insertDelivery(record)`

- [ ] **Step 1: Write the migration test.** It covers "Migrations create the tables": a
  `createTestStore({ modules: [skillsMigrations] })` lists the eight tables from Contracts.
  Expect FAIL.
- [ ] **Step 2: Implement the schema and the migration.** Follow the pattern of
  `packages/model-pools/src/store/migrations.ts`. Expect PASS.
- [ ] **Step 3: Write the failing repository tests.** Cover these cases:
  - version numbers 1 then 2;
  - `putFiles` twice with the same hash stores one row per path;
  - the `readFiles` bytes round trip;
  - settings with no row give `[]`;
  - a delivery record round trip with items in position order and warnings;
  - a corrupt `spec` JSON throws, naming the source id.
- [ ] **Step 4: Implement `skillsRepository`.** Store dates as ISO strings and JSON columns
  through a parse step that throws on a defect. Expect PASS.
- [ ] **Step 5: Verify and commit.** Run `bun run check`. Commit
  `feat(skills): skills migrations and SQLite repository`.

---

## Task 3: Source fetchers — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/skills/src/adapters/fetch/{folder,git,index}.ts` with a `.test.ts` beside
  `folder` and `git`
- Modify: `packages/skills/src/server/index.ts` (export `createSourceFetcher`)

**Interfaces:**
- Consumes: `SourceFetcher`, `Snapshot`, `FetchErrorCode` (Task 1); `CommandRunner`,
  `bunCommandRunner` (`@livespec/repo-git`).
- Produces: `createSourceFetcher` (Contracts).

- [ ] **Step 1: Write the failing tests for `folder.test.ts`.** Cover these scenarios and cases:
  - "Relative folder is refused";
  - a missing folder gives `not-found`;
  - "Links are not followed": a symlink `a/secret` to a file outside is skipped;
  - `.git/` is skipped;
  - a total over `MAX_SOURCE_BYTES`, or more than 10 000 files, gives `too-large`, counted while
    reading so the read stops at the cap;
  - a root path that is a symlink to a folder is followed (only the root).
- [ ] **Step 2: Implement the folder fetcher.** Use `readdir` with `withFileTypes` and `lstat`, and
  read regular files only. Expect PASS.
- [ ] **Step 3: Write the failing tests for `git.test.ts`.** Build a fixture repository in a temp
  folder with `bunCommandRunner`, passing `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`,
  `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` through `opts.env`. Commit `x/SKILL.md`, tag
  `v1`, then make a second commit. Cover these scenarios and cases:
  - "Git source at a ref", with `allowedSchemes: ["file:"]`: the files equal the tag tree and the
    revision equals `git rev-parse v1^{commit}`;
  - an unknown ref gives `not-found`;
  - a non-existent repository gives `unreachable`;
  - `file:` with the default schemes gives `invalid-source`;
  - "Option-like ref is refused": `--upload-pack=touch /tmp/x` gives `invalid-source`, and a
    `recordingCommandRunner` (`@livespec/repo-git/testing`) saw no command; so do the refs `a:b`,
    `x..y`, `*`, `a~1`, `@{u}` and `a b`;
  - "Non-https URL is refused": `http://example.com/s.git`, `git@host:p.git`, `not a url` and
    `https://user:tok@host/s.git` give `invalid-source` with no command run;
  - "Temporary clone is removed": the temp folder is gone after a success and after a failure;
  - "Hash ignores the source": the fixture's `x/` read through the git fetcher and through the
    folder fetcher gives an equal `contentHash` through `discoverSkills`.
- [ ] **Step 4: Implement the git fetcher.** Parse the URL with `new URL`, refuse credentials and
  disallowed schemes, and validate the ref with the `git check-ref-format` rules (no leading `-`,
  no `..`, `@{`, control characters, space, `~ ^ : ? * [ \`), then run `init`,
  `remote add origin <url>`, `fetch --depth 1 --no-tags origin <ref>`, `checkout --detach FETCH_HEAD` and `rev-parse HEAD`,
  each through the runner with `env: {}` and a timeout of 120 000 ms. Read the tree with the folder
  reader. Remove the temp folder in `finally`. Map stderr `couldn't find remote ref` to
  `not-found`, and every other failure to `unreachable`. Expect PASS.
- [ ] **Step 5: Implement `createSourceFetcher`** dispatching on `spec.kind`. A test in
  `folder.test.ts` covers "Fetch failures are named" through the dispatcher for all three codes.
- [ ] **Step 6: Verify and commit.** Run `bun run check`. Commit
  `feat(skills): git and folder source fetchers`.

---

## Task 4: File-system delivery adapters — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/skills/src/adapters/{materialiser,skill-links,agent-skill-scanner,link-excludes,codec}.ts`,
  `packages/skills/src/testing/make-writable.ts`
  with a `.test.ts` beside each
- Modify: `packages/skills/src/server/index.ts`

**Interfaces:**
- Consumes: `Materialiser`, `SkillLinks`, `AgentSkillScanner`, `LinkExcludes`, `SkillLinkSpec`,
  `LinkResult` (Task 1); `GitPort` (`@livespec/contracts`); `GitCli` (`@livespec/repo-git`, tests).
- Produces: `createMaterialiser`, `fsSkillLinks`, `fsAgentSkillScanner`, `gitLinkExcludes`,
  `bunSkillCodec` (Contracts).

- [ ] **Step 1: Write the failing tests for `materialiser.test.ts`.** Cover these scenarios and
  cases:
  - "Materialised files are read-only": mode `0o444`, and `writeFile` rejects with `EACCES`;
  - the folder mode is `0o555`;
  - a second `ensure` returns the same path without rewriting it (mtime unchanged);
  - "Missing folder is restored": `chmod` back, remove, then `ensure` again;
  - "stale temp folder does not block materialise";
  - two concurrent `ensure` calls for one hash both return the path (the loser's `rename` failing
    with `EEXIST` or `ENOTEMPTY` means present).
- [ ] **Step 2: Implement the materialiser.** Write to `<root>/v/.tmp-<hash>-<random>/<name>`.
  Rename the writable folder `<root>/v/.tmp-<hash>-<random>` to `<root>/v/<hash>` (same parent),
  then set the modes deepest first. If the target already exists, make the temp folder writable
  and remove it. Expect PASS.
- [ ] **Step 3: Write the failing tests for `skill-links.test.ts`.** Cover these cases:
  - `created` makes the parent folders and a symlink to the target;
  - a second call gives `in-place`;
  - a user folder at the path gives `path-exists` and stays unchanged;
  - a symlink to another target gives `path-exists`;
  - "parent path that is a file yields link-failed";
  - "Symlinked parent is not followed": `.agents/skills` is a symlink to an outside folder, so
    `inspect` gives `blocked`, `link` gives `link-failed`, and the outside folder stays empty;
  - `isDirectory` is false for a missing path.
- [ ] **Step 4: Implement `fsSkillLinks`.** `inspect` checks each parent with `lstat`, where missing
  is fine and a symlink or a non-folder is `blocked`, then checks the leaf with `lstat` and
  `readlink`. `link` calls `inspect`, creates the missing parents one level at a time with `mkdir`
  (not `recursive`), then runs `symlink(target, path, "dir")`. Errors return `link-failed`. Expect
  PASS.
- [ ] **Step 5: Write the failing tests for `agent-skill-scanner.test.ts`.** Use a temp home and
  worktree. Cover these cases:
  - names come from folder names and from the front-matter `name`;
  - a symlinked skill folder (`~/.claude/skills/x` → elsewhere) is counted;
  - a link into `skillsRoot` is ignored;
  - missing folders are fine;
  - the worktree is optional.
- [ ] **Step 6: Implement `fsAgentSkillScanner`.** Expect PASS.
- [ ] **Step 7: Write the failing test for `link-excludes.test.ts`.** Use a `GitCli` fixture clone
  with a worktree. Write a file under `.agents/skills/a/`, add `/.agents/skills/a` through
  `gitLinkExcludes`, and expect the worktree status to be clean. A git error maps to `failed`.
- [ ] **Step 8: Implement `gitLinkExcludes` and `bunSkillCodec`.** Expect PASS.
- [ ] **Step 9: Verify and commit.** Run `bun run check`. Commit
  `feat(skills): materialiser, skill links, agent skill scanner and link excludes`.

---

## Task 5: Skill library service — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3, Task 4

**Files:**
- Create:
  - `packages/skills/src/server/{deps,skill-library,import-source,update-source,project-settings,prepare-session,reuse,pin,deliver,record,queries,serial,traced,test-support}.ts`
  - `packages/skills/src/server/{import-source,update-source,project-settings,prepare-session,reuse,pin,deliver,record,queries,traced}.test.ts`
- Modify: `packages/skills/src/server/index.ts` (export `createSkillLibrary` and the types)

**Interfaces:**
- Consumes: Tasks 1 to 4; `transact` (`@livespec/store`); `ScriptedAgentSession`, `ManualClock`,
  `noopLogger`, `noopTracer` (`@livespec/contracts/fakes`); `GitCli`.
- Produces: `createSkillLibrary`, `SkillLibrary`, `SkillLibraryDeps`.
- Units:
  - `import-source.ts` and `update-source.ts` each export one function that takes the deps and the
    input.
  - `deliver.ts` holds the three per-method functions:
    `deliverFlag(paths)`, `deliverProjectDir(deps, worktreeDir, skills)` and
    `deliverInline(skills with SKILL.md text)`.
  - `deps.ts`: `SkillLibraryDeps` and `reposFor(uow)`.
  - `pin.ts`: `pinSet(deps, req): Async<{ set: ResolvedSet; pinned: readonly (SetCandidate & { files: readonly SnapshotFile[] })[] }, "pack-not-found" | "invalid-skill">` reads and parses the pack skills, reads the latest shared versions and the settings, then resolves.
  - `reuse.ts`: `reuseSession(deps, record, req): Async<PreparedSession, "invalid-request" | "exclude-failed">` rebuilds the result from a stored record.
  - `record.ts`: `buildRecord(req, items, warnings, at): DeliveryRecord`, plus `itemsFor(set, results)`.
  - `prepare-session.ts` orchestrates only. It runs through a keyed serial per session id: reuse if a record exists; otherwise pin, materialise, scan, deliver, build the record and store it.
  - `test-support.ts` holds `buildLibrary(overrides?)` on a temp store and temp root, plus the
    `recordingTracer` and `recordingLogger` helpers, modelled on
    `packages/projects/src/server/test-support.ts`.

- [ ] **Step 0: Create the service skeleton.** Write `deps.ts` (`SkillLibraryDeps`, `reposFor(uow)`,
  and `readRepos(db)` casting `Kysely<OutboxTables & SkillsTables>` to `Kysely<SkillsTables>` for
  reads outside a unit), `serial.ts` (`createSerial`, and `createKeyedSerial` that drops a key once
  its chain is idle; a copy, because model-pools does not export its own), `test-support.ts`
  (`buildLibrary(overrides?)` with a temp store, temp root, folder fetcher, `fsSkillLinks`,
  `StaticSkillScanner([])`, `emptyPackSkills`, `ManualClock`, `noopLogger`, `noopTracer`), and
  `skill-library.ts` with `createSkillLibrary` delegating each method to a module function that
  returns `err(domainError("failed", "not implemented"))` until its step. Run `bun run check`
  (typecheck only matters here) and expect PASS.
- [ ] **Step 1: Write the failing tests for `import-source.test.ts`.** Use folder sources on temp
  folders and `StaticSourceFetcher`. Cover these scenarios:
  - "Folder with two skills";
  - "One invalid skill blocks the import": `listSources()` and `listSkills()` are empty;
  - "Name already taken";
  - "Fetch failures are named": nothing is stored;
  - "Listing versions";
  - "Valid skill is accepted": end to end through import;
  - "Same source imported twice": `source-exists`;
  - "Folder with two skills" also asserts `kind: "shared"` in `listSkills()`.
- [ ] **Step 2: Implement `importSource`.** Run it through a serial chain shared with
  `updateSource`. Fetch, then `discoverSkills(snapshot, codec)`, then check names against the
  repository, then one `transact`: `insertSource`, then per skill `putFiles`, `insertSkill` and
  `addVersion`. The revision is the snapshot revision, or else the hash of all skills' hashes.
  Expect PASS.
- [ ] **Step 3: Write the failing tests for `update-source.test.ts`.** Cover these scenarios and
  cases:
  - "Changed skill gets a new version";
  - "Unchanged source creates nothing";
  - a restore-only update (a skill back with unchanged content) reports `updated`;
  - "Removed skill is orphaned", plus a prepared session still gets `b` version 1;
  - "Failed update changes nothing";
  - a restored skill;
  - an unknown id gives `source-not-found`;
  - a new skill whose name belongs to another source gives `name-taken`;
  - a source that now holds no skill gives `no-skills`, and nothing is orphaned.
- [ ] **Step 4: Implement `updateSource`** with `diffUpdate`, writing in one `transact`. Expect PASS.
- [ ] **Step 5: Write the failing tests for `project-settings.test.ts`.** Cover these scenarios:
  - "Default is enabled";
  - "Unknown role is refused": the setting is unchanged;
  - "Restoring the default";
  - "Disable is per project", through `projectSkills`.
- [ ] **Step 6: Implement the project settings.** `projectSkills` merges the library skills with the
  rows, and `setProjectSkill` validates, then puts or deletes the row. Expect PASS.
- [ ] **Step 7: Write the failing tests for `pin.test.ts` and `record.test.ts`.** Cover these
  cases:
  - `pinSet` reads no pack without `req.pack`;
  - `pinSet` maps an unknown pack to `pack-not-found`;
  - `pinSet` maps an invalid pack skill to `invalid-skill`;
  - `pinSet` uses the latest shared versions;
  - `buildRecord` keeps the set order, then appends the `shadowed-by-pack` items after the
    delivered ones.
- [ ] **Step 8: Implement `pin.ts` and `record.ts`.** Expect PASS.
- [ ] **Step 9: Write the failing tests for `deliver.test.ts`.** Cover these scenarios:
  - "Inline text in set order", where the worktree is unchanged;
  - "Links stay out of git status", with a `GitCli` fixture clone, a worktree and
    `gitLinkExcludes`;
  - "User files are not touched": only `/.agents/skills/a` is excluded, and there is a
    `path-exists` warning;
  - "Exclude failure writes no link": a `LinkExcludes` that fails gives `exclude-failed`, and no
    link exists;
  - "Symlinked parent is not followed": `.agents/skills` links to an outside folder, which stays
    empty; the warning is `link-failed` with path `.agents/skills/a`; `.claude/skills/a` is still
    linked; only `/.claude/skills/a` is excluded.
- [ ] **Step 10: Implement `deliver.ts`.** For `project-dir`, the order is:
  1. Run `inspect` on every link.
  2. Exclude the `free` and `ours` paths; on failure, return `exclude-failed`.
  3. Run `link` on those paths.
  4. `occupied` gives a `path-exists` warning and `blocked` gives a `link-failed` warning.
  Expect PASS.
- [ ] **Step 11: Write the failing tests for `prepare-session.test.ts`.** Cover these scenarios and
  cases:
  - "pi receives the skills through --skill": pass `skillPaths` to
    `new ScriptedAgentSession().create({ …, skillPaths })`. The paths are absolute, in order, and
    each holds `SKILL.md`.
  - "Disabled skill is not delivered", for each of the three methods.
  - "Role limit".
  - "Session without a pack": an `InMemoryPackSkills` that records calls gets 0 calls.
  - "Pack version not found": no record.
  - A pack skill with an invalid name gives `invalid-skill`.
  - "Running session keeps its versions after an update".
  - "Prepare is repeatable across restarts": a second `buildLibrary` on the same database file and
    root.
  - "Equal sessions share paths".
  - "Missing folder is restored": through `prepareSession`.
  - "Missing worktree is refused": no record.
  - "Collision is warned once": `StaticSkillScanner(["tdd"])`.
  - "Record after flag delivery".
  - "Pack skills come first" and "Pack skill shadows a shared skill": the shadowed item is stored
    as `not-delivered` with `shadowed-by-pack`.
  - "concurrent prepare of one session stores one record";
  - a second prepare of `s1` with another method gives `invalid-request`.
  `reuse.test.ts` covers the reuse path in isolation:
  - it re-materialises a missing folder;
  - "Project-dir links are restored on reuse";
  - it adds no warning;
  - "reuse with failing excludes gives `exclude-failed` and writes no link".
- [ ] **Step 12: Implement `reuse.ts`, then `prepare-session.ts`.** `prepare-session.ts` composes
  `reuseSession`, `pinSet`, the materialiser, the scanner, `deliver*` and `buildRecord`, and
  stores the pack files and the record in one `transact`. It adds no logic of its own beyond
  request validation (`invalid-request`). Expect PASS.
- [ ] **Step 13: Write the failing tests for `queries.test.ts` and `traced.test.ts`.** Cover these
  scenarios and cases:
  - "Unknown session" gives `not-found`;
  - `listVersions` of an unknown name gives `skill-not-found`;
  - "Refused import is traced": the span `skills.importSource` carries `error.code` `no-skills`,
    and the logger has a `warn` entry with `source.kind` and `error.code`.
- [ ] **Step 14: Implement `queries.ts` and `traced.ts`, and wrap `createSkillLibrary` with `traced`.** Follow the
  `traced` pattern in `packages/projects/src/server/traced.ts`. Expect PASS.
- [ ] **Step 15: Verify and commit.** Run `bun run check`. Commit
  `feat(skills): skill library service with per-session delivery`.

---

## Task 6: Composition root wiring — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Modify:
  - `apps/web/src/lib/server/composition/{compose,tokens,wire}.ts`
  - `apps/web/package.json` (add `@livespec/skills`)
  - `tests/web/composition/{wire,compose,forge-tokens}.test.ts`

**Interfaces:**
- Consumes: `createSkillLibrary`, `skillsMigrations`, `SkillsTables`, the adapters and
  `emptyPackSkills` (Tasks 1 to 5).
- Produces: `SkillLibraryToken`, `AppAdapters.skills` (Contracts).

- [ ] **Step 1: Write the failing tests.**
  - In `wire.test.ts`, "Container from fakes" also resolves `SkillLibraryToken`, and
    `listSkills()` is `[]`.
  - In `compose.test.ts`, "Container from AppConfig" lists the `skills` migrations and the token.
  - Add the new scenario "Skill library service uses the app store and data dir": import a temp
    folder holding skill `a`, then `prepareSession({ delivery: "flag", role: "scout", … })` without
    a pack. Skill `a` is in `listSkills()`, and the path starts with `<dataDir>/skills/`.
  - Expect FAIL.
- [ ] **Step 2: Implement the wiring.** Add `@livespec/skills` to `apps/web/package.json` and run
  `bun install`.
  - `compose.ts` adds `skillsMigrations` and passes
    `skills: { root: join(config.dataDir, "skills"), home: deps.home }`.
  - `tokens.ts` adds the token and the tables.
  - `wire.ts` binds a singleton built from the resolver with these deps:
    - `db`: `StoreToken`;
    - `fetcher`: `a.skills.fetcher ?? createSourceFetcher()`;
    - `materialiser`: `createMaterialiser(root)`;
    - `links`: `fsSkillLinks()`;
    - `excludes`: `gitLinkExcludes(resolve(GitToken))`;
    - `scanner`: `a.skills.scanner ?? fsAgentSkillScanner({ home, skillsRoot: root, codec: bunSkillCodec })`;
    - `pack`: `a.skills.pack ?? emptyPackSkills`;
    - `codec`: `bunSkillCodec`;
    - `Clock`, `Logger` and `Tracer`.
  - Update every existing `wireApp` call in tests to pass `skills`.
- [ ] **Step 3: Run the tests.** Run `bun test tests/web` and expect PASS. Then run
  `bun run check` and expect PASS.
- [ ] **Step 4: Commit** `feat(web): wire the skill library into the composition root`.

---

## Scenario → test

**skill-library:**

| Scenario | Test |
|---|---|
| Domain stays free of infrastructure | `tests/repo/skills-guard.test.ts` |
| Migrations create the tables | `store/migrations.test.ts` |
| Valid skill is accepted | `domain/skill-format.test.ts`, `server/import-source.test.ts` |
| Invalid name is rejected | `domain/skill-format.test.ts` |
| Oversized skill is rejected | `domain/skill-format.test.ts` |
| Missing front matter is invalid | `domain/skill-format.test.ts` |
| Name comes from the front matter | `domain/skill-format.test.ts` |
| Hash ignores the source | `domain/content-hash.test.ts`, `adapters/fetch/git.test.ts` |
| Folder with two skills | `server/import-source.test.ts` |
| Git source at a ref | `adapters/fetch/git.test.ts` |
| Skill at the source root | `domain/discover.test.ts`, `server/import-source.test.ts` |
| One invalid skill blocks the import | `server/import-source.test.ts` |
| Name already taken | `server/import-source.test.ts` |
| Same source imported twice | `server/import-source.test.ts` |
| Non-https URL is refused | `adapters/fetch/git.test.ts` |
| Option-like ref is refused | `adapters/fetch/git.test.ts` |
| Relative folder is refused | `adapters/fetch/folder.test.ts` |
| Fetch failures are named | `adapters/fetch/folder.test.ts`, `adapters/fetch/git.test.ts`, `server/import-source.test.ts` |
| Links are not followed | `adapters/fetch/folder.test.ts` |
| Temporary clone is removed | `adapters/fetch/git.test.ts` |
| Listing versions | `server/import-source.test.ts` |
| Changed skill gets a new version | `server/update-source.test.ts` |
| Removed skill is orphaned | `server/update-source.test.ts` |
| Failed update changes nothing | `server/update-source.test.ts` |
| Unchanged source creates nothing | `server/update-source.test.ts` |
| Restored skill is an update | `server/update-source.test.ts` |
| Default is enabled | `server/project-settings.test.ts` |
| Unknown role is refused | `domain/settings.test.ts`, `server/project-settings.test.ts` |
| Restoring the default | `server/project-settings.test.ts` |
| Pack skills come first | `domain/resolve-set.test.ts`, `server/prepare-session.test.ts` |
| Session without a pack | `server/prepare-session.test.ts` |
| Pack version not found | `server/prepare-session.test.ts` |
| Disabled skill is not delivered | `server/prepare-session.test.ts` |
| Disable is per project | `server/project-settings.test.ts`, `server/prepare-session.test.ts` |
| Phase limit | `domain/resolve-set.test.ts` |
| Role limit | `domain/resolve-set.test.ts`, `server/prepare-session.test.ts` |
| Pack skill shadows a shared skill | `domain/resolve-set.test.ts`, `server/prepare-session.test.ts` |
| Running session keeps its versions after an update | `server/prepare-session.test.ts` |
| Prepare is repeatable across restarts | `server/prepare-session.test.ts` |
| Project-dir links are restored on reuse | `server/reuse.test.ts` |
| Materialised files are read-only | `adapters/materialiser.test.ts` |
| Missing folder is restored | `adapters/materialiser.test.ts`, `server/prepare-session.test.ts` |
| Equal sessions share paths | `server/prepare-session.test.ts` |
| pi receives the skills through --skill | `server/prepare-session.test.ts` |
| Links stay out of git status | `server/deliver.test.ts`, `adapters/link-excludes.test.ts` |
| Missing worktree is refused | `server/prepare-session.test.ts` |
| Exclude failure writes no link | `server/deliver.test.ts` |
| Symlinked parent is not followed | `adapters/skill-links.test.ts`, `server/deliver.test.ts` |
| User files are not touched | `adapters/skill-links.test.ts`, `server/deliver.test.ts` |
| Inline text in set order | `server/deliver.test.ts`, `domain/delivery-plan.test.ts` |
| Collision is warned once | `server/prepare-session.test.ts` |
| Record after flag delivery | `server/prepare-session.test.ts` |
| Unknown session | `server/queries.test.ts` |
| Fake passes the contract | `fakes/pack-skills.test.ts` |
| Refused import is traced | `server/traced.test.ts` |

All `skill-library` test paths are under `packages/skills/src/` unless they start with `tests/`.

**composition-root:**

| Scenario | Test |
|---|---|
| Container from AppConfig | `tests/web/composition/compose.test.ts` |
| Container from fakes | `tests/web/composition/wire.test.ts` |
| Skill library service uses the app store and data dir | `tests/web/composition/compose.test.ts` |
| Other unchanged scenarios | Existing tests in `tests/web/composition/` |
