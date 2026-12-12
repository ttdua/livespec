import { afterEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { idOf } from "@livespec/contracts";
import { must, skillMd } from "../testing/files.ts";
import { buildLibrary, tempFolder, writeFolder, type BuiltLibrary } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function setup(files: Record<string, string>) {
  const built: BuiltLibrary = await buildLibrary();
  cleanups.push(() => built.dispose());
  const path = await tempFolder(files);
  cleanups.push(() => rm(path, { recursive: true, force: true }));
  const imported = await built.library.importSource({ kind: "folder", path });
  if (!imported.ok) throw new Error(imported.error.message);
  return { ...built, path, id: imported.value.source.id };
}

const versionsOf = async (b: BuiltLibrary, name: string) => {
  const r = await b.library.listVersions(name);
  return r.ok ? r.value : [];
};

describe("updateSource", () => {
  test("Changed skill gets a new version", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a"), "b/SKILL.md": skillMd("b") });
    await writeFolder(b.path, { "a/SKILL.md": skillMd("a", "Changed") });
    const r = await b.library.updateSource(b.id);
    expect(r.ok && r.value).toMatchObject({
      status: "updated",
      updated: ["a"],
      unchanged: ["b"],
      added: [],
      orphaned: [],
      restored: [],
    });
    const a = await versionsOf(b, "a");
    expect(a.map((v) => v.version)).toEqual([1, 2]);
    expect(must(a[0]).contentHash).not.toBe(must(a[1]).contentHash);
    expect((await versionsOf(b, "b")).map((v) => v.version)).toEqual([1]);
  });

  test("an updated skill shows its new description", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a", "Old") });
    await writeFolder(b.path, { "a/SKILL.md": skillMd("a", "Fresh text") });
    await b.library.updateSource(b.id);
    expect((await b.library.listSkills())[0]?.description).toBe("Fresh text");
  });

  test("a restored skill shows its new description", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a"), "b/SKILL.md": skillMd("b", "Old") });
    await rm(`${b.path}/b`, { recursive: true });
    await b.library.updateSource(b.id);
    await writeFolder(b.path, { "b/SKILL.md": skillMd("b", "Back again") });
    await b.library.updateSource(b.id);
    expect((await b.library.listSkills()).find((s) => s.name === "b")?.description).toBe(
      "Back again",
    );
  });

  test("Unchanged source creates nothing", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a") });
    const r = await b.library.updateSource(b.id);
    expect(r.ok && r.value.status).toBe("already-up-to-date");
    expect(await versionsOf(b, "a")).toHaveLength(1);
  });

  test("Removed skill is orphaned", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a"), "b/SKILL.md": skillMd("b") });
    await rm(`${b.path}/b`, { recursive: true });
    const r = await b.library.updateSource(b.id);
    expect(r.ok && r.value).toMatchObject({ status: "updated", orphaned: ["b"] });
    const skills = await b.library.listSkills();
    expect(skills.find((s) => s.name === "b")).toMatchObject({ orphaned: true, latestVersion: 1 });
    const prepared = await b.library.prepareSession({
      sessionId: idOf("session", "s1"),
      projectId: idOf("project", "p1"),
      agentId: idOf("agent", "ag"),
      role: "implementer",
      delivery: "flag",
    });
    expect(prepared.ok && prepared.value.record.items.map((i) => [i.name, i.version])).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
  });

  test("Restored skill is an update", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a"), "b/SKILL.md": skillMd("b") });
    await rm(`${b.path}/b`, { recursive: true });
    await b.library.updateSource(b.id);
    await writeFolder(b.path, { "b/SKILL.md": skillMd("b") });
    const r = await b.library.updateSource(b.id);
    expect(r.ok && r.value).toMatchObject({ status: "updated", restored: ["b"], updated: [] });
    expect((await b.library.listSkills()).find((s) => s.name === "b")?.orphaned).toBe(false);
    expect(await versionsOf(b, "b")).toHaveLength(1);
  });

  test("a restored skill with changed content gets a new version", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a"), "b/SKILL.md": skillMd("b") });
    await rm(`${b.path}/b`, { recursive: true });
    await b.library.updateSource(b.id);
    await writeFolder(b.path, { "b/SKILL.md": skillMd("b", "New") });
    const r = await b.library.updateSource(b.id);
    expect(r.ok && r.value).toMatchObject({ restored: ["b"], updated: ["b"] });
    expect(await versionsOf(b, "b")).toHaveLength(2);
  });

  test("a new skill is added at version 1", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a") });
    await writeFolder(b.path, { "c/SKILL.md": skillMd("c") });
    const r = await b.library.updateSource(b.id);
    expect(r.ok && r.value.added).toEqual(["c"]);
    expect((await versionsOf(b, "c")).map((v) => v.version)).toEqual([1]);
  });

  test("Failed update changes nothing", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a") });
    const before = await b.library.listSkills();
    await rm(b.path, { recursive: true });
    const r = await b.library.updateSource(b.id);
    expect(!r.ok && r.error.code).toBe("not-found");
    expect(await b.library.listSkills()).toEqual(before);
    expect(await versionsOf(b, "a")).toHaveLength(1);
  });

  test("an unknown id is source-not-found", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a") });
    const r = await b.library.updateSource(999);
    expect(!r.ok && r.error.code).toBe("source-not-found");
  });

  test("a new skill whose name belongs to another source is name-taken", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a") });
    const other = await tempFolder({ "z/SKILL.md": skillMd("z") });
    cleanups.push(() => rm(other, { recursive: true, force: true }));
    await b.library.importSource({ kind: "folder", path: other });
    await writeFolder(b.path, { "dup/SKILL.md": skillMd("z") });
    const r = await b.library.updateSource(b.id);
    expect(!r.ok && r.error.code).toBe("name-taken");
    expect(await b.library.listSkills()).toHaveLength(2);
  });

  test("a source that now holds no skill is no-skills and nothing is orphaned", async () => {
    const b = await setup({ "a/SKILL.md": skillMd("a") });
    await rm(`${b.path}/a`, { recursive: true });
    await writeFolder(b.path, { "readme.md": "x" });
    const r = await b.library.updateSource(b.id);
    expect(!r.ok && r.error.code).toBe("no-skills");
    expect((await b.library.listSkills())[0]?.orphaned).toBe(false);
  });
});
