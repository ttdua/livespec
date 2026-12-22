import type { PackRecord, PackVersion } from "../../src/domain/pack.ts";
import type { PackRepository } from "../../src/server/ports.ts";

const copy = <T>(value: T): T => structuredClone(value);

/** In-memory `PackRepository` with the same refusals as the SQLite one. */
export class InMemoryPackRepository implements PackRepository {
  private readonly packs = new Map<string, PackRecord>();
  private readonly stored = new Map<string, PackVersion>();

  async findPack(id: string) {
    const pack = this.packs.get(id);
    return pack === undefined ? undefined : copy(pack);
  }

  async list() {
    return [...this.packs.values()].toSorted((a, b) => (a.id < b.id ? -1 : 1)).map(copy);
  }

  async versions(packId: string) {
    return [...this.stored.values()]
      .filter((v) => v.packId === packId)
      .toSorted((a, b) => a.number - b.number)
      .map(copy);
  }

  async version(id: string) {
    const v = this.stored.get(id);
    return v === undefined ? undefined : copy(v);
  }

  async flows(ids: readonly string[]) {
    return [...new Set(ids)].flatMap((id) => {
      const v = this.stored.get(id);
      return v === undefined
        ? []
        : [{ id: v.id, number: v.number, phaseIds: v.manifest.phases.map((p) => p.id) }];
    });
  }

  async insertPack(pack: PackRecord) {
    if (this.packs.has(pack.id)) throw new Error(`pack ${pack.id} already exists`);
    this.packs.set(pack.id, copy(pack));
  }

  async insertVersion(version: PackVersion) {
    if (!this.packs.has(version.packId)) throw new Error(`pack ${version.packId} not found`);
    if (this.stored.has(version.id)) throw new Error(`version ${version.id} already exists`);
    for (const v of this.stored.values()) {
      if (v.packId === version.packId && v.number === version.number) {
        throw new Error(`version ${version.number} of pack ${version.packId} already exists`);
      }
    }
    this.stored.set(version.id, copy(version));
  }
}
