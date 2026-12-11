# Install refuses a different source Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** `PacksService.install` refuses a source that differs from the recorded source of an existing pack, with `source-mismatch`.

**Architecture:** A pure `sameSource` helper in the pack domain; `installPack` looks up the pack after the manifest loads and refuses before any write. The check runs inside the existing serial chain.

**Tech Stack:** TypeScript, Bun test, `@livespec/contracts` (`domainError`, `err`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `sameSource` | new | `(a: PackSourceSpec, b: PackSourceSpec) => boolean`, in `packages/packs/src/domain/pack.ts` | no |
| `source-mismatch` error | new | `DomainError<"source-mismatch">` with details `{ packId: string; recorded: PackSourceSpec; given: PackSourceSpec }` | yes |
| `PacksService.install` | modified | `(src: PackSource) => Async<InstallResult, "invalid-manifest" \| "source-mismatch">` | yes |
| `installPack` | modified | same error widening as above | no |

---

## Task 1: Source comparison and install guard — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Easy
**Blocked by:** none

Files: modify `packages/packs/src/domain/pack.ts`, `packages/packs/src/server/install-pack.ts`, `packages/packs/src/server/packs-service.ts`; create `packages/packs/src/domain/pack.test.ts`; modify `packages/packs/src/server/packs-service.test.ts`.

- [ ] **Step 1:** In `pack.test.ts` write failing tests for `sameSource`: equal git (url+ref), different ref, different url, equal folder, different folder, bundled vs bundled, bundled vs git. Run `bun test packages/packs/src/domain/pack.test.ts` → fails.
- [ ] **Step 2:** Implement `sameSource` in `pack.ts` (compare `kind`, then url+ref or path). Test passes.
- [ ] **Step 3:** In `packs-service.test.ts`, `describe("install")`, add failing tests: (a) install `p` from `gitSpec`, then a snapshot named `p` from another git spec → `error.code === "source-mismatch"`, details name `p`, recorded and given, `versions("p")` still length 1; (b) install `bundledAgentSkills()` then a git-source snapshot whose manifest name is `agent-skills` (build with `manifest([...], "agent-skills")`) → `source-mismatch`, current version unchanged; (c) reinstall `p` from its recorded source with changed content → version 2 created (regression guard, already green); (d) a mismatch whose URL carries credentials is logged with code and message only. Specs in these tests have explicit `ref` values, and (a) uses the same url with a different `ref`. Run → (a), (b) and (d) fail.
- [ ] **Step 4:** In `install-pack.ts`, after `loadManifest` succeeds, `const existing = await deps.repo.findPack(loaded.value.manifest.name)`; if defined and `!sameSource(existing.source, src.source)` return `err(domainError("source-mismatch", ..., { packId, recorded, given }))`. The message names the pack id only. Widen the return type to `"invalid-manifest" | "source-mismatch"`.
- [ ] **Step 5:** Widen `install` in `packs-service.ts` to the same error type. Run `bun test packages/packs` → green, bundled tests unchanged.
- [ ] **Step 6:** Run `bun run check`. Commit `feat(packs): refuse an install whose source differs from the recorded source`.

---

## Scenario → test

- Install refuses a different source → `packs-service.test.ts` "install refuses a different source" (Step 3a)
- Bundled name is not taken over by a git source → `packs-service.test.ts` "bundled name is not taken over" (Step 3b)
- Design's no-source-in-logs decision → Step 3d
- Same source reinstall is not a mismatch → `packs-service.test.ts` "same source reinstall" (Step 3c); `sameSource` unit tests cover the normalised comparison
