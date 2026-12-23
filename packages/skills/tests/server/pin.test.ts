import { afterEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { file, must, skillMd } from "../testing/files.ts";
import { readRepos } from "../../src/server/deps.ts";
import { pinSet } from "../../src/server/pin.ts";
import {
  buildLibrary,
  importSkills,
  recordingPack,
  request,
  writeFolder,
  type BuiltLibrary,
} from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function setup(overrides: Parameters<typeof buildLibrary>[0] = {}): Promise<BuiltLibrary> {
  const built = await buildLibrary(overrides);
  cleanups.push(() => built.dispose());
  return built;
}

const packSkill = (name: string, text = skillMd(name)) => ({
  name,
  description: "d",
  files: [file("SKILL.md", text), file("notes.md", "n")],
});

describe("pinSet", () => {
  test("reads no pack without req.pack", async () => {
    const pack = recordingPack({});
    const b = await setup({ pack });
    const path = await importSkills(b.library, { "a/SKILL.md": skillMd("a") });
    cleanups.push(() => rm(path, { recursive: true, force: true }));
    const r = await pinSet(b.deps, request());
    expect(pack.calls).toHaveLength(0);
    expect(r.ok && r.value.set.skills.map((s) => s.name)).toEqual(["a"]);
  });

  test("maps an unknown pack version to pack-not-found", async () => {
    const b = await setup({ pack: recordingPack({}) });
    const r = await pinSet(b.deps, request({ pack: { versionId: "nope", phaseId: "define" } }));
    expect(!r.ok && r.error.code).toBe("pack-not-found");
  });

  test("maps an invalid pack skill to invalid-skill", async () => {
    const pack = recordingPack({
      v1: { define: { implementer: [packSkill("Bad_Name", skillMd("Bad_Name"))] } },
    });
    const b = await setup({ pack });
    const r = await pinSet(b.deps, request({ pack: { versionId: "v1", phaseId: "define" } }));
    expect(!r.ok && r.error.code).toBe("invalid-skill");
  });

  test("a pack skill whose front-matter name differs from the reported name is invalid-skill", async () => {
    const pack = recordingPack({
      v1: { define: { implementer: [packSkill("reported", skillMd("actual"))] } },
    });
    const b = await setup({ pack });
    const r = await pinSet(b.deps, request({ pack: { versionId: "v1", phaseId: "define" } }));
    expect(!r.ok && r.error.code).toBe("invalid-skill");
    const text = JSON.stringify(!r.ok && r.error);
    expect(text).toContain("reported");
    expect(text).toContain("actual");
  });

  test("pins pack skills as workflow with the content hash and no version", async () => {
    const pack = recordingPack({ v1: { define: { implementer: [packSkill("p")] } } });
    const b = await setup({ pack });
    const r = await pinSet(b.deps, request({ pack: { versionId: "v1", phaseId: "define" } }));
    expect(r.ok && r.value.pinned).toHaveLength(1);
    if (!r.ok) return;
    expect(r.value.pinned[0]).toMatchObject({ name: "p", kind: "workflow", version: null });
    expect(r.value.pinned[0]?.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.value.pinned[0]?.files.map((f) => f.path)).toEqual(["SKILL.md", "notes.md"]);
  });

  test("uses the latest shared versions and their stored files", async () => {
    const b = await setup();
    const path = await importSkills(b.library, { "a/SKILL.md": skillMd("a") });
    cleanups.push(() => rm(path, { recursive: true, force: true }));
    await writeFolder(path, { "a/SKILL.md": skillMd("a", "v2") });
    await b.library.updateSource(must((await readRepos(b.deps.db).listSources())[0]).id);
    const r = await pinSet(b.deps, request());
    expect(r.ok && r.value.pinned[0]).toMatchObject({ name: "a", kind: "shared", version: 2 });
    expect(r.ok && r.value.pinned[0]?.files.map((f) => f.path)).toEqual(["SKILL.md"]);
  });
});
