import type { Holder } from "@livespec/projects";
import type { ProjectId } from "@livespec/contracts";
import type { PackRecord } from "../domain/pack.ts";
import type { Gate } from "../domain/manifest.ts";
import type { PhaseKind } from "@livespec/contracts";
import type { PacksServiceDeps } from "./deps.ts";

export type PackListVersion = Readonly<{
  id: string;
  number: number;
  sourceRevision: string;
  installedAt: Date;
  phases: readonly { id: string; kind: PhaseKind; gate: Gate }[];
}>;

export type PackList = Readonly<{
  packs: readonly {
    pack: PackRecord;
    currentVersionId: string;
    versions: readonly PackListVersion[];
  }[];
  holders: readonly Holder[];
}>;

export async function listPacks(deps: PacksServiceDeps, projectId?: ProjectId): Promise<PackList> {
  const packs = [];
  for (const pack of await deps.repo.list()) {
    const versions = await deps.repo.versions(pack.id);
    const current = versions[versions.length - 1];
    if (current === undefined) continue;
    packs.push({
      pack,
      currentVersionId: current.id,
      versions: versions.map((v) => ({
        id: v.id,
        number: v.number,
        sourceRevision: v.sourceRevision,
        installedAt: v.installedAt,
        phases: v.manifest.phases.map((p) => ({ id: p.id, kind: p.kind, gate: p.gate })),
      })),
    });
  }
  const holders =
    projectId === undefined
      ? []
      : (await Promise.all(deps.holderSources.map((s) => s.holders(projectId)))).flat();
  return { packs, holders };
}
