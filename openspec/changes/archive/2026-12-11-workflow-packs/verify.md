# Verification Report

**Change**: `workflow-packs`
**Verified at**: `2026-12-10 19:20`
**Iteration**: `1`
**Verifier**: parent session (fresh runs) + `superspec.verifier` (independent evidence, read-only)

---

## 1. Structural Validation (`openspec validate workflow-packs`)

- [x] The command passes for this change

**Result**:

```text
openspec validate workflow-packs        -> Change 'workflow-packs' is valid
openspec validate workflow-packs --strict (verifier, exit 0) -> valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

26 of 26 boxes are `- [x]`, 0 open (`grep -c` run in this invocation; `openspec instructions apply` reports 26/26).

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (no REMOVED requirement)
- [x] RENAMED: not applicable (no RENAMED requirement)

Paths: `packs/…` = `packages/packs/src/…`, `projects/…` = `packages/projects/src/…`.

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| Packs package | ADDED | Pass | `packages/packs/package.json`; `packs/index.ts:1-19`; no `@livespec/di` import (grep empty) |
| Core check catalog | ADDED | Pass | `packs/domain/catalog.ts:3-16`, `:20-22` |
| Pack manifest | ADDED | Pass | `packs/domain/manifest.ts:28-43`; `validate-manifest.ts:24-33`; `validate-phase.ts` |
| Manifest field shapes | ADDED | Pass | `validate-phase.ts` (`validateSkills`, `validateSubagent`), `validate-fields.ts:53,68` |
| Manifest validation with field paths | ADDED | Pass | `validate-manifest.ts:24-33`; `domain/issues.ts:4`; `manifest.ts:47-51` |
| Checks are limited to the catalog | ADDED | Pass | `validate-phase.ts` `validateChecks` |
| Manifest loader | ADDED | Pass | `domain/load-manifest.ts:16-28,40-63` |
| Immutable pack versions | ADDED | Pass | `store/pack-repository.ts:41-47` (insert only); `store/migrations.ts:25-26` |
| Install creates versions only for new content | ADDED | Pass | `server/install-pack.ts:29-46` |
| Update from source | ADDED | Pass | `server/update-pack.ts:16-84`; `domain/breaking.ts:5` |
| Bundled agent-skills pack | ADDED | Pass | `bundled/agent-skills.ts:5-16`; `bundled/install-bundled.ts:5-8`; manifest `bundled/agent-skills/manifest.yaml` |
| Pin resolution | ADDED | Pass | `server/resolve-pin.ts:6-20` |
| Holder source port | ADDED | Pass | `server/ports.ts:18`; `fakes/holder-source.ts:5` |
| Pack switch guard | ADDED | Pass | `server/workflow-pack-guard.ts:14-38` |
| Pack list read | ADDED | Pass | `server/list-packs.ts:25-48` |
| Pack skills adapter | ADDED | Pass | `server/pack-skills.ts:6-24` |
| Packs persistence | ADDED | Pass | `store/migrations.ts:4-35` (`202612170000_packs_create_tables`), `store/pack-repository.ts` |
| Traced pack commands | ADDED | Pass | `server/packs-service.ts:28-54` (spans), `logFailure` `:19-26` |
| Project references | MODIFIED | Pass | `projects/domain/validate-settings.ts:47` (`workflowPack` stays a non-empty string; target checked only by the guard, `project-service.ts:61-83`) |
| Changing project settings | MODIFIED | Pass | `projects/server/project-service.ts:61-83` (`guardPackSwitch`); codes `projects/domain/values.ts:80-81` |
| Composition root | MODIFIED | Pass | `compose.ts:118,160,169`; `wire.ts:200-201,247,252-270,486` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun test` (cwd `/Users/naicoi/Projects/oss/livespec.workflow-packs`)
**Result**: exit 0, 3563 pass, 0 fail, 11967 expect() calls, 408 files. Verifier's targeted run `bun test packages/packs packages/projects tests/web/composition`: exit 0, 299 pass, 0 fail.

74 scenarios (workflow-packs 39, project-settings 9, composition-root 26) each map to a test by name; 0 scenarios without a test. Mapping (abridged; the verifier's full table is in its report):

| Scenario | Test |
|---|---|
| Catalog matches the platform design | `catalog.test.ts` |
| Valid manifest; Wrong role key; Negative limit; Every invalid field; Unknown field; Duplicate phase id; Unknown check; Check in disallowed kind | `validate-manifest.test.ts` |
| Missing skill; Unparsable YAML | `load-manifest.test.ts` |
| First install; Stored versions cannot change; Repositories pass the contract; Versions survive restart | `repository-contract.ts` via `repositories.test.ts` |
| Identical reinstall; Newer revision identical; Changed content; Update adds/breaking/unreferenced/unknown pack/unreachable; pins; list; traced | `packs-service.test.ts` |
| Bundled loads and validates; installed once | `bundled/bundled.test.ts` |
| Holder fake passes the contract | `fakes/holder-source.test.ts` |
| Guard: refused/allowed/several/uninstalled | `workflow-pack-guard.test.ts` |
| Skills order; unknown version; adapter contract | `pack-skills.test.ts` |
| project-settings: all 9 (incl. guard scenarios) | `project-service.test.ts`; wire tests on real SQLite |
| composition-root: bundled pack, guard wired, before-packs migrations | `tests/web/composition/wire.test.ts`, `compose.test.ts` |
| Entries are importable | `tests/repo/packs-entries.test.ts` |

Limit: mapping rests on test names and spot-checked bodies, not on every assertion.

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

**Drift warnings** (non-blocking):

- `design.md` (Decisions, guard bullet; Risks, first bullet) says the guard is called "inside the unit". The code calls it before the settings unit (`projects/server/project-service.ts:61-83`) to avoid the single-connection deadlock found in the final review. `apply.md` records this deviation; the design text is stale.
- `plan.md` Task 7 and composition-root spec say a source "that returns no holders" is bound when none is passed; the code uses `holderSources ?? []` (`wire.ts:201`). Behaviour is equivalent (no holders).
- Accepted debt (recorded in `apply.md`): `install` ignores a different `source` for an existing pack (`server/install-pack.ts:24-28`); must be refused before an install endpoint exists.

Contracts compared with the code (all matched): `CHECK_CATALOG`, `PackManifest`/`PackPhase`, `loadManifest`, `InvalidManifest`, `PackSourceSpec`, `PackRecord`, `PackVersion` (id `${packId}@${number}`, deviation recorded), `Holder` (in projects), `HolderSource`, `PacksService`, `WorkflowPackGuard`, `ProjectErrorCode`, `packsMigrations` (`202612170000_packs_create_tables`, deviation recorded). `PackList`/`InstallResult` shapes read from `list-packs.ts`/`install-pack.ts`; not compared field by field (not verified at field level).

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

`git status --porcelain` is empty (`.superpowers/` is gitignored).

**Commit range**: `e56ede7..58fe864` (21 commits; `apply.md` records `e56ede7..24a515d` and a later docs-only tidy commit follows it)

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting: stale `design.md` guard placement; accepted install-source debt; `PackList`/`InstallResult` not compared field by field; scenario mapping by test name.
- [ ] FAIL

**Next step**:

Run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`. Before finalizing, update `design.md` (guard placement) to match the code; apply.md's range is `e56ede7..24a515d`, the head also includes the docs-only tidy commit.

## Issues

**CRITICAL**: none.

**WARNING**
1. `design.md` guard placement is stale (see section 5). Recommendation: reword the guard bullet and the first Risk to "runs before the settings unit after the version check; the unit's `expectedVersion` check keeps the write atomic".
2. Install-source debt (see section 5). Recommendation: add a backlog item; refuse a source mismatch when an install endpoint is added.

**SUGGESTION**
1. Update `apply.md` commit range to the final head or accept docs-only commits after the receipt.
2. Add a field-level test for `PackList`/`InstallResult` shapes if the UI (`ui-settings-library`) consumes them.
