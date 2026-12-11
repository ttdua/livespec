import type { PackSkill, SourceSpec } from "@livespec/skills";
import type { PackManifest } from "./manifest.ts";

/** Where a pack comes from; stored as JSON in `workflow_pack.source`. */
export type PackSourceSpec = SourceSpec | { kind: "bundled" };

export type PackRecord = Readonly<{ id: string; name: string; source: PackSourceSpec }>;

/** Immutable installed content of a pack. `sourceRevision` is the content hash when the snapshot had none. */
export type PackVersion = Readonly<{
  id: string;
  packId: string;
  number: number;
  sourceRevision: string;
  contentHash: string;
  manifest: PackManifest;
  skills: readonly PackSkill[];
  installedAt: Date;
}>;

/** Exact source equality: git url and ref, folder path, or both bundled. */
export function sameSource(a: PackSourceSpec, b: PackSourceSpec): boolean {
  if (a.kind === "git") return b.kind === "git" && a.url === b.url && a.ref === b.ref;
  if (a.kind === "folder") return b.kind === "folder" && a.path === b.path;
  return b.kind === "bundled";
}
