## Context

`@livespec/projects` stores the `workflowPack` setting as free text and changes settings through `changeSettings(id, expectedVersion, patch)`, which validates, decides and stores inside one `transact` unit. `@livespec/skills` already defines the `PackSkills` port (`skillsFor({ packVersionId, phaseId, role })`), a contract suite, and binds `emptyPackSkills` in `wire.ts`. `@livespec/contracts` owns `PHASE_KINDS` and `SESSION_ROLES`. `30-platform.md` §4 fixes the manifest parts, the 12-check catalog, the switching rules and the two tables.

## Goals / Non-Goals

**Goals:**
- One pack contract any pack follows, validated with field paths.
- Immutable versions, updatable from source, with a breaking-update rule.
- A switch guard that names holders, without a dependency cycle.

**Non-Goals:**
- Other packs, storing the pin on a change or Shaping, running checks (each owning change).
- A UI (`ui-settings-library` reads the list).

## Decisions

- **New package `@livespec/packs`** with `domain/` (pure: manifest types, catalog, validation, breaking diff), `store/` (migration, Kysely repository), `server/` (service), `fakes/`, `testing/`. Reason: keeps the Project aggregate free of pack logic and gives downstream changes a small dependency.
- **Guard port defined in `@livespec/projects`**: `WorkflowPackGuard.check(projectId, packId): Async<void, "pack-switch-refused" | "pack-not-installed">` with refusal details `{ holders }`, where `Holder` is also defined in projects and imported by packs (packs → projects, never the reverse). `changeSettings` calls it before the settings unit, after the version check passes (stale version → `settings-conflict` wins), and only when the patch changes `workflowPack` to a different value; the guard queries the store through its own handle, and calling it inside the unit would deadlock the single connection. `@livespec/packs` implements it. Projects therefore never imports packs. A guard binding is optional in `ProjectServiceDeps`; absent means no check (keeps existing tests valid). The refusal is returned as the error code `pack-switch-refused`, so `ProjectErrorCode` gains `pack-switch-refused` and `pack-not-installed`. This is a `public` contract.
- **Manifest format: YAML at `manifest.yaml` in the snapshot root, parsed through the skill library's `SkillCodec`** (same approach as `SkillCodec`), validated whole before anything is stored; every problem is reported as a dotted field path. The manifest is a normalised subset of pi-livespec's file: `name`, `phases[]` (`id`, `kind`, `gate`, `checks`, `skills.required/optional` per role, `subagents`, `fragments`), `loops`, `limits`. Phase `kind` must be in `PHASE_KINDS`; `gate` in `human | self | escalating`; checks in the catalog and allowed for the phase kind. pi-livespec parts `decisions` and `init` are dropped (not in the v1 contract).
- **Catalog as data** in `domain/catalog.ts`: a map check name → allowed phase kinds, equal to the table in `30-platform.md`. Adding a check is a change to this capability.
- **Tables** `workflow_pack` (id, source, name) and `workflow_pack_version` (id, pack id, version number, source revision, manifest JSON, skills snapshot JSON, installed at). Rows of versions are insert-only; Install compares the content hash with the pack's current version only, so identical content is a no-op while a revert to older content creates the next version. "Current version" is the highest version number of the pack. Migration module name `packs`.
- **Skills snapshot** stores each pack skill (name, description, files) in pack order per version, so `PackSkills.skillsFor` reads the stored snapshot and never the network. The adapter selects skills by the manifest: for a phase and role, required then optional, in manifest order.
- **Update from source**: fetch a snapshot via the existing `SourceFetcher`, parse manifest and skills, validate, then compare with the current version. The update is refused as breaking, naming the missing skills, when a skill referenced by the current manifest is absent from the new snapshot; unreferenced skills may disappear. Identical content creates nothing. The bundled pack is installed at start from files shipped in the repo at the pinned commit; its update is a newer pinned commit shipped with the app.
- **Holders**: `HolderSource.holders(projectId): Promise<readonly Holder[]>` with `Holder = { kind: "change" | "shaping"; id; title? }`. The service merges several sources. The composition root binds an empty source until `change-lifecycle` and `shaping` register theirs. The in-memory fake is public from `@livespec/packs/fakes`.
- **List read**: `listPacks()` returns packs, each with its versions and, for the given project, its holders, in one call (traced), matching `30-platform.md` §1b.
- **Observability**: commands run through `traced` with spans `packs.install`, `packs.update`, `packs.resolve`, `packs.list`; no secrets involved.

## Risks / Trade-offs

- [Guard runs before the settings unit, so a holder can appear between the guard and the save] → the unit's `expectedVersion` check keeps the settings write atomic, and a holder appearing in that gap is covered by the pin being taken at Start, which resolves the version, not the setting.
- [Manifest too loose for later packs] → the validator is strict on unknown fields so the contract widens only through this capability.
- [Bundled pack drifts from upstream] → pinned commit recorded as the version's source revision; updating is an explicit commit bump.
- [Breaking rule too strict] → only skills referenced by the current manifest count; extra skills may be dropped.
