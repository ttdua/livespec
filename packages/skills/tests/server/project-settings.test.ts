import { afterEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { idOf } from "@livespec/contracts";
import { skillMd } from "../testing/files.ts";
import { buildLibrary, tempFolder } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function setup() {
  const built = await buildLibrary();
  cleanups.push(() => built.dispose());
  const path = await tempFolder({ "a/SKILL.md": skillMd("a"), "b/SKILL.md": skillMd("b") });
  cleanups.push(() => rm(path, { recursive: true, force: true }));
  await built.library.importSource({ kind: "folder", path });
  return built.library;
}
const p1 = idOf("project", "p1");
const p2 = idOf("project", "p2");

describe("project settings", () => {
  test("Default is enabled", async () => {
    const library = await setup();
    expect(await library.projectSkills(p1)).toEqual([
      { name: "a", enabled: true, roles: null, phaseKinds: null },
      { name: "b", enabled: true, roles: null, phaseKinds: null },
    ]);
  });

  test("Unknown role is refused", async () => {
    const library = await setup();
    const r = await library.setProjectSkill(p1, "a", { enabled: true, roles: ["designer"] });
    expect(!r.ok && r.error.code).toBe("invalid-setting");
    expect((await library.projectSkills(p1))[0]).toEqual({
      name: "a",
      enabled: true,
      roles: null,
      phaseKinds: null,
    });
  });

  test("an unknown skill is refused", async () => {
    const library = await setup();
    const r = await library.setProjectSkill(p1, "zzz", { enabled: false });
    expect(!r.ok && r.error.code).toBe("invalid-setting");
  });

  test("Restoring the default", async () => {
    const library = await setup();
    const before = await library.projectSkills(p2);
    const off = await library.setProjectSkill(p1, "a", { enabled: false });
    expect(off.ok && off.value.enabled).toBe(false);
    const on = await library.setProjectSkill(p1, "a", { enabled: true });
    expect(on.ok && on.value).toEqual({ name: "a", enabled: true, roles: null, phaseKinds: null });
    expect(await library.projectSkills(p1)).toEqual(before);
  });

  test("a limit is stored and listed", async () => {
    const library = await setup();
    await library.setProjectSkill(p1, "a", {
      enabled: true,
      roles: ["implementer"],
      phaseKinds: ["build"],
    });
    expect((await library.projectSkills(p1))[0]).toEqual({
      name: "a",
      enabled: true,
      roles: ["implementer"],
      phaseKinds: ["build"],
    });
  });

  test("Disable is per project", async () => {
    const library = await setup();
    await library.setProjectSkill(p1, "a", { enabled: false });
    expect((await library.projectSkills(p1)).find((s) => s.name === "a")?.enabled).toBe(false);
    expect((await library.projectSkills(p2)).find((s) => s.name === "a")?.enabled).toBe(true);
  });
});
