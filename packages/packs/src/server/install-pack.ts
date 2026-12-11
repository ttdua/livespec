import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { LoadedPack } from "../domain/load-manifest.ts";
import { loadManifest } from "../domain/load-manifest.ts";
import { contentHash } from "../domain/content-hash.ts";
import type { InvalidManifest } from "../domain/manifest.ts";
import {
  sameSource,
  type PackSourceSpec,
  type PackVersion,
  type PackRecord,
} from "../domain/pack.ts";
import type { PacksServiceDeps } from "./deps.ts";
import type { PackSource } from "./ports.ts";

export type InstallResult = Readonly<{ pack: PackRecord; version: PackVersion; created: boolean }>;

/**
 * Stores a new version only when the content differs from the CURRENT (highest) version, so a
 * revert to older content is a new version. Concurrent installs are not serialised here.
 */
export async function installLoaded(
  deps: PacksServiceDeps,
  source: PackSourceSpec,
  revision: string | null,
  loaded: LoadedPack,
): Async<InstallResult, never> {
  const hash = contentHash(loaded.manifest, loaded.skills, (b) => deps.codec.sha256(b));
  const id = loaded.manifest.name;
  let pack = await deps.repo.findPack(id);
  if (pack === undefined) {
    pack = { id, name: loaded.manifest.name, source };
    await deps.repo.insertPack(pack);
  }
  const versions = await deps.repo.versions(id);
  const current = versions[versions.length - 1];
  if (current !== undefined && current.contentHash === hash) {
    return ok({ pack, version: current, created: false });
  }
  const number = (current?.number ?? 0) + 1;
  const version: PackVersion = {
    id: `${id}@${number}`,
    packId: id,
    number,
    sourceRevision: revision ?? hash,
    contentHash: hash,
    manifest: loaded.manifest,
    skills: loaded.skills,
    installedAt: deps.clock.now(),
  };
  await deps.repo.insertVersion(version);
  return ok({ pack, version, created: true });
}

export async function installPack(
  deps: PacksServiceDeps,
  src: PackSource,
): Async<InstallResult, "invalid-manifest" | "source-mismatch"> {
  const loaded = loadManifest(src.snapshot, deps.codec);
  if (!loaded.ok) return err<InvalidManifest>(loaded.error);
  const packId = loaded.value.manifest.name;
  const existing = await deps.repo.findPack(packId);
  if (existing !== undefined && !sameSource(existing.source, src.source)) {
    return err(
      domainError("source-mismatch", `pack ${packId} is installed from a different source`, {
        packId,
        recorded: existing.source,
        given: src.source,
      }),
    );
  }
  return installLoaded(deps, src.source, src.snapshot.revision, loaded.value);
}
