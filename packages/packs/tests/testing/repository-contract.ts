import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { PackManifest } from "../../src/domain/manifest.ts";
import type { PackRecord, PackVersion } from "../../src/domain/pack.ts";
import type { PackRepository } from "../../src/server/ports.ts";

type Setup = () => Promise<{ repo: PackRepository; dispose: () => Promise<void> }>;

function manifestOf(phases: readonly string[]): PackManifest {
  return {
    name: "demo",
    phases: phases.map((id) => ({
      id,
      kind: "build",
      gate: "self",
      checks: [],
      skills: {},
      subagents: [],
      fragments: {},
    })),
    loops: {},
    limits: {},
  };
}

export function packOf(id: string): PackRecord {
  return { id, name: `${id} pack`, source: { kind: "bundled" } };
}

export function versionOf(
  id: string,
  packId: string,
  number: number,
  contentHash = `hash-${id}`,
  phases: readonly string[] = [],
): PackVersion {
  return {
    id,
    packId,
    number,
    sourceRevision: "rev",
    contentHash,
    manifest: manifestOf(phases),
    skills: [
      {
        name: "s",
        description: "d",
        files: [{ path: "SKILL.md", bytes: new Uint8Array([0, 1, 255]) }],
      },
    ],
    installedAt: new Date(1000 + number),
  };
}

export function describePackRepositoryContract(label: string, setup: Setup): void {
  describe(`pack repository contract: ${label}`, () => {
    let repo: PackRepository;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ repo, dispose } = await setup());
    });
    afterEach(async () => {
      await dispose();
    });

    test("insert then read a pack and a version", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1));
      expect(await repo.findPack("p1")).toEqual(packOf("p1"));
      expect(await repo.version("v1")).toEqual(versionOf("v1", "p1", 1));
    });

    test("unknown pack and version find nothing", async () => {
      expect(await repo.findPack("nope")).toBeUndefined();
      expect(await repo.version("nope")).toBeUndefined();
    });

    test("versions are ordered by number", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v2", "p1", 2));
      await repo.insertVersion(versionOf("v1", "p1", 1));
      expect((await repo.versions("p1")).map((v) => v.number)).toEqual([1, 2]);
    });

    test("a version with an existing id is refused and the stored one is unchanged", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1));
      await expect(repo.insertVersion(versionOf("v1", "p1", 2, "other"))).rejects.toThrow();
      expect(await repo.version("v1")).toEqual(versionOf("v1", "p1", 1));
      expect(await repo.versions("p1")).toHaveLength(1);
    });

    test("a second version with the same (pack, number) is refused and the stored one is unchanged", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1));
      await expect(repo.insertVersion(versionOf("v1b", "p1", 1, "other"))).rejects.toThrow();
      expect(await repo.version("v1b")).toBeUndefined();
      expect(await repo.version("v1")).toEqual(versionOf("v1", "p1", 1));
    });

    test("the same number may exist in another pack", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertPack(packOf("p2"));
      await repo.insertVersion(versionOf("a", "p1", 1));
      await repo.insertVersion(versionOf("b", "p2", 1));
      expect(await repo.versions("p2")).toHaveLength(1);
    });

    test("the same content hash may appear in two versions (revert)", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1, "same"));
      await repo.insertVersion(versionOf("v2", "p1", 2, "other"));
      await repo.insertVersion(versionOf("v3", "p1", 3, "same"));
      expect((await repo.versions("p1")).map((v) => v.contentHash)).toEqual([
        "same",
        "other",
        "same",
      ]);
    });

    test("a version of an unknown pack is refused", async () => {
      await expect(repo.insertVersion(versionOf("v1", "ghost", 1))).rejects.toThrow();
      expect(await repo.version("v1")).toBeUndefined();
    });

    test("a pack with an existing id is refused", async () => {
      await repo.insertPack(packOf("p1"));
      await expect(repo.insertPack({ ...packOf("p1"), name: "changed" })).rejects.toThrow();
      expect(await repo.findPack("p1")).toEqual(packOf("p1"));
    });

    test("flows returns the given versions' phase ids in flow order", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1, "h1", ["define", "build"]));
      await repo.insertVersion(versionOf("v2", "p1", 2, "h2", ["define", "build", "review"]));
      await repo.insertVersion(versionOf("v3", "p1", 3, "h3", ["define"]));
      const flows = (await repo.flows(["v2", "v1"])).toSorted((a, b) => (a.id < b.id ? -1 : 1));
      expect(flows).toEqual([
        { id: "v1", number: 1, phaseIds: ["define", "build"] },
        { id: "v2", number: 2, phaseIds: ["define", "build", "review"] },
      ]);
    });

    test("flows returns one entry per version for duplicate ids", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1, "h1", ["define"]));
      expect(await repo.flows(["v1", "v1"])).toHaveLength(1);
    });

    test("flows omits unknown ids", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1, "h1", ["define"]));
      expect((await repo.flows(["v1", "nope"])).map((f) => f.id)).toEqual(["v1"]);
    });

    test("flows of no id is empty", async () => {
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1));
      expect(await repo.flows([])).toEqual([]);
    });

    test("list returns the packs", async () => {
      expect(await repo.list()).toEqual([]);
      await repo.insertPack(packOf("p2"));
      await repo.insertPack(packOf("p1"));
      expect((await repo.list()).map((p) => p.id)).toEqual(["p1", "p2"]);
    });
  });
}
