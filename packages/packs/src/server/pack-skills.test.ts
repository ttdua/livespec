import { describe, expect, test } from "bun:test";
import { describePackSkillsContract } from "@livespec/skills/testing";
import { InMemoryPackRepository } from "../fakes/repositories.ts";
import type { PackManifest } from "../domain/manifest.ts";
import type { PackVersion } from "../domain/pack.ts";
import { createPackSkills } from "./pack-skills.ts";

const skill = (name: string) => ({ name, description: name, files: [] });
const manifest: PackManifest = {
  name: "demo",
  loops: {},
  limits: {},
  phases: [
    {
      id: "build",
      kind: "implement",
      gate: "self",
      checks: [],
      subagents: [],
      fragments: {},
      skills: { main: { required: ["b", "a"], optional: ["c"] } },
    },
  ],
} as unknown as PackManifest;
const version: PackVersion = {
  id: "v1",
  packId: "demo",
  number: 1,
  sourceRevision: "r",
  contentHash: "h",
  manifest,
  skills: [skill("a"), skill("b"), skill("c"), skill("d")],
  installedAt: new Date(0),
};

const setup = async () => {
  const repo = new InMemoryPackRepository();
  await repo.insertPack({ id: "demo", name: "demo", source: { kind: "bundled" } });
  await repo.insertVersion(version);
  return repo;
};

describe("createPackSkills", () => {
  test("lists required then optional in manifest order", async () => {
    const pack = createPackSkills(await setup());
    const r = await pack.skillsFor({ packVersionId: "v1", phaseId: "build", role: "main" });
    expect(r.ok && r.value.map((s) => s.name)).toEqual(["b", "a", "c"]);
  });

  test("unknown version, phase and role", async () => {
    const pack = createPackSkills(await setup());
    const none = await pack.skillsFor({ packVersionId: "x", phaseId: "build", role: "main" });
    expect(!none.ok && none.error.code).toBe("not-found");
    const phase = await pack.skillsFor({ packVersionId: "v1", phaseId: "zzz", role: "main" });
    expect(phase.ok && phase.value).toEqual([]);
    const role = await pack.skillsFor({ packVersionId: "v1", phaseId: "build", role: "scout" });
    expect(role.ok && role.value).toEqual([]);
  });
});

const repo = await setup();
describePackSkillsContract("createPackSkills", () => ({
  pack: createPackSkills(repo),
  known: { versionId: "v1", phaseId: "build", role: "main", names: ["b", "a", "c"] },
}));
