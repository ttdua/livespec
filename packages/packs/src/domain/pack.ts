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
