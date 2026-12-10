import { domainError, err, type Async } from "@livespec/contracts";
import { breakingSkills } from "../domain/breaking.ts";
import { discoverSkills, type PackSkill, type Snapshot } from "@livespec/skills";
import { invalidManifest } from "../domain/manifest.ts";
import { loadManifest } from "../domain/load-manifest.ts";
import type { PacksServiceDeps } from "./deps.ts";
import { installLoaded, type InstallResult } from "./install-pack.ts";

export type UpdateError =
  | "invalid-manifest"
  | "pack-not-installed"
  | "breaking-update"
  | "source-unavailable";

/** Refetches the pack's recorded source; nothing is stored when the update would break the pack. */
export async function updatePack(
  deps: PacksServiceDeps,
  packId: string,
): Async<InstallResult, UpdateError> {
  const pack = await deps.repo.findPack(packId);
  if (pack === undefined) {
    return err(domainError("pack-not-installed", `pack ${packId} is not installed`, { packId }));
  }
  if (pack.source.kind === "bundled") {
    return err(
      domainError("source-unavailable", `pack ${packId} is bundled and updates with the app`, {
        packId,
      }),
    );
  }
  const fetched = await deps.fetcher.fetch(pack.source);
  if (!fetched.ok) {
    return err(
      domainError("source-unavailable", `source of pack ${packId} is unavailable`, {
        packId,
        reason: fetched.error.code,
      }),
    );
  }
  const breaking = await breakingError(deps, packId, fetched.value);
  if (breaking !== undefined) return err(breaking);
  const loaded = loadManifest(fetched.value, deps.codec);
  if (!loaded.ok) return err(loaded.error);
  if (loaded.value.manifest.name !== packId) {
    return err(
      invalidManifest([
        {
          path: "name",
          message: `manifest name "${loaded.value.manifest.name}" differs from installed pack "${packId}"`,
        },
      ]),
    );
  }
  return installLoaded(deps, pack.source, fetched.value.revision, loaded.value);
}

/** Skills of the snapshot by name; a snapshot without any skill has none. Other skill problems are left to manifest validation. */
function snapshotSkills(
  deps: PacksServiceDeps,
  snapshot: Snapshot,
): readonly PackSkill[] | undefined {
  const found = discoverSkills(snapshot, deps.codec);
  if (found.ok)
    return found.value.map((s) => ({ name: s.name, description: s.description, files: s.files }));
  return found.error.code === "no-skills" ? [] : undefined;
}

/** Runs before manifest validation so a deleted referenced skill is reported as breaking. */
async function breakingError(deps: PacksServiceDeps, packId: string, snapshot: Snapshot) {
  const versions = await deps.repo.versions(packId);
  const current = versions[versions.length - 1];
  const next = snapshotSkills(deps, snapshot);
  if (current === undefined || next === undefined) return undefined;
  const missing = breakingSkills(current.manifest, next);
  if (missing.length === 0) return undefined;
  return domainError(
    "breaking-update",
    `update would remove referenced skills: ${missing.join(", ")}`,
    {
      packId,
      missing,
    },
  );
}
