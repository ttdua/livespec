import type { PackRecord, PackVersion } from "../domain/pack.ts";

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
