import type { ProjectId } from "@livespec/contracts";
import type { Holder } from "@livespec/projects";
import type { Snapshot } from "@livespec/skills";
import type { PackRecord, PackSourceSpec, PackVersion } from "../domain/pack.ts";

/** Insert-only: there is no update or delete. Inserts that violate an id or (pack, number) rule reject. */
export type PackRepository = {
  findPack(id: string): Promise<PackRecord | undefined>;
  list(): Promise<readonly PackRecord[]>;
  /** Versions of a pack ordered by number ascending. */
  versions(packId: string): Promise<readonly PackVersion[]>;
  version(id: string): Promise<PackVersion | undefined>;
  insertPack(pack: PackRecord): Promise<void>;
  insertVersion(version: PackVersion): Promise<void>;
};

/** Reports work that currently holds a project's pack (changes, shapings). */
export type HolderSource = { holders(projectId: ProjectId): Promise<readonly Holder[]> };

/** Input of `install`: where the snapshot came from and the snapshot itself. */
export type PackSource = Readonly<{ source: PackSourceSpec; snapshot: Snapshot }>;

/** The project's chosen pack id, `undefined` when the project does not exist. */
export type ProjectLookup = { workflowPackOf(id: ProjectId): Promise<string | undefined> };
