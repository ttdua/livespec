import { domainError, err, type Async } from "@livespec/contracts";
import { breakingSkills } from "../domain/breaking.ts";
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
  const loaded = loadManifest(fetched.value, deps.codec);
  if (!loaded.ok) return err(loaded.error);
  const versions = await deps.repo.versions(packId);
  const current = versions[versions.length - 1];
  const missing =
    current === undefined ? [] : breakingSkills(current.manifest, loaded.value.skills);
  if (missing.length > 0) {
    return err(
      domainError(
        "breaking-update",
        `update would remove referenced skills: ${missing.join(", ")}`,
        {
          packId,
          missing,
        },
      ),
    );
  }
  return installLoaded(deps, pack.source, fetched.value.revision, loaded.value);
}
