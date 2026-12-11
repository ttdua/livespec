## Context

`installPack` loads the manifest, then `installLoaded` finds the pack by manifest `name` and, if present, appends a version without looking at `PackRecord.source`. `update` is safe: it refetches the recorded source. `PackSourceSpec` is `{git: url, ref} | {folder: path} | {bundled}`. `sourceKey` in `@livespec/skills` is internal (not exported).

## Goals / Non-Goals

**Goals:**
- Refuse an install whose source differs from the recorded source of the same-named pack, storing nothing.
- Keep identical-source reinstalls working.

**Non-Goals:**
- The install/update endpoint and UI.
- Re-pointing an existing pack to a new source.

## Decisions

- **Refuse a taken name.** A second source for a taken name must rename the pack in its manifest. Alternatives: a derived id `name@<hash>` (breaks "id = manifest `name`", opaque ids, changes `update`'s name check) and an explicit re-point action (needs a mutable source on an insert-only repository). Both can be added later.
- **Error code `source-mismatch`**, details `{ packId, recorded, given }` (the `PackSourceSpec` values). `install` returns `"invalid-manifest" | "source-mismatch"`. `PacksService.install` logs code and message only, so no URL reaches logs; the details are for the caller.
- **Check placement:** in `installPack` after the manifest loads and before `installLoaded` writes, via `repo.findPack`. Runs inside the existing serial chain, so check and write are atomic. `update` is unchanged: it passes the recorded source, so it cannot mismatch.
- **Equality:** a small `sameSource(a, b)` in `packages/packs/src/domain/pack.ts` comparing kind, then url+ref or path. A local helper rather than exporting `sourceKey` from `@livespec/skills`, to avoid widening that package's public API.

## Risks / Trade-offs

- A legitimately moved repository cannot be installed under its old name → author renames, or a later re-point change; accepted.
- Comparison is exact: the same repo with a different `ref` is a different source → refused; intended, `update` follows the recorded ref.
- `details.recorded` and `details.given` may hold credentials embedded in a URL → the future install endpoint MUST NOT serialise `details` raw to a client; logs already omit them.
