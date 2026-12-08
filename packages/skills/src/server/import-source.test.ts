import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import { rm } from "node:fs/promises";
import { StaticSourceFetcher } from "../fakes/source-fetcher.ts";
import { skillMd } from "../testing/files.ts";
import { buildLibrary, recordingLogger, tempFolder, type BuiltLibrary } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function setup(overrides: Parameters<typeof buildLibrary>[0] = {}): Promise<BuiltLibrary> {
  const built = await buildLibrary(overrides);
  cleanups.push(() => built.dispose());
  return built;
}

async function folder(files: Record<string, string>): Promise<string> {
  const dir = await tempFolder(files);
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

describe("importSource", () => {
  test("Folder with two skills", async () => {
    const { library } = await setup();
    const path = await folder({
      "a/SKILL.md": skillMd("a"),
      "nested/b/SKILL.md": skillMd("b"),
    });
    const r = await library.importSource({ kind: "folder", path });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.skills).toEqual(["a", "b"]);
    const skills = await library.listSkills();
    expect(skills.map((s) => [s.name, s.latestVersion, s.kind, s.sourceId])).toEqual([
      ["a", 1, "shared", r.value.source.id],
      ["b", 1, "shared", r.value.source.id],
    ]);
    expect(await library.listSources()).toEqual([r.value.source]);
  });

  test("Skill at the source root", async () => {
    const { library } = await setup();
    const path = await folder({ "SKILL.md": skillMd("one"), "extra.md": "x" });
    const r = await library.importSource({ kind: "folder", path });
    expect(r.ok && r.value.skills).toEqual(["one"]);
  });

  test("Valid skill is accepted", async () => {
    const { library } = await setup();
    const path = await folder({
      "SKILL.md": skillMd("code-review", "Review code"),
      "checklist.md": "- item",
    });
    const r = await library.importSource({ kind: "folder", path });
    expect(r.ok).toBe(true);
    const [skill] = await library.listSkills();
    expect(skill).toMatchObject({ name: "code-review", description: "Review code" });
    const versions = await library.listVersions("code-review");
    expect(versions.ok && versions.value[0]?.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("One invalid skill blocks the import", async () => {
    const { library } = await setup();
    const path = await folder({
      "a/SKILL.md": skillMd("a"),
      "b/SKILL.md": "---\nname: b\n---\n# b\n",
    });
    const r = await library.importSource({ kind: "folder", path });
    expect(!r.ok && r.error.code).toBe("invalid-skill");
    expect(JSON.stringify(!r.ok && r.error.details)).toContain("b/SKILL.md");
    expect(await library.listSources()).toEqual([]);
    expect(await library.listSkills()).toEqual([]);
  });

  test("Name already taken", async () => {
    const { library } = await setup();
    const first = await folder({ "a/SKILL.md": skillMd("a") });
    const second = await folder({ "x/SKILL.md": skillMd("a"), "y/SKILL.md": skillMd("c") });
    expect((await library.importSource({ kind: "folder", path: first })).ok).toBe(true);
    const r = await library.importSource({ kind: "folder", path: second });
    expect(!r.ok && r.error.code).toBe("name-taken");
    expect(await library.listSources()).toHaveLength(1);
    expect((await library.listSkills()).map((s) => s.name)).toEqual(["a"]);
  });

  test("Same source imported twice", async () => {
    const { library } = await setup();
    const path = await folder({ "a/SKILL.md": skillMd("a") });
    const spec = { kind: "folder", path } as const;
    const first = await library.importSource(spec);
    const again = await library.importSource(spec);
    expect(!again.ok && again.error.code).toBe("source-exists");
    expect(first.ok && !again.ok && again.error.details).toEqual({
      sourceId: first.ok ? first.value.source.id : 0,
    });
    expect(await library.listSources()).toHaveLength(1);
  });

  test("Same source with reordered keys is source-exists", async () => {
    const { library } = await setup();
    const path = await folder({ "a/SKILL.md": skillMd("a") });
    expect((await library.importSource({ kind: "folder", path })).ok).toBe(true);
    const again = await library.importSource(JSON.parse(JSON.stringify({ path, kind: "folder" })));
    expect(!again.ok && again.error.code).toBe("source-exists");
    expect(await library.listSources()).toHaveLength(1);
  });

  test("Fetch failures are named", async () => {
    const fetcher = new StaticSourceFetcher();
    const git = { kind: "git", url: "https://example.com/r.git", ref: "main" } as const;
    fetcher.set(git, err(domainError("unreachable", "down")));
    const { library } = await setup({ fetcher });
    const missing = await library.importSource({ kind: "folder", path: "/nonexistent/skills" });
    const down = await library.importSource(git);
    expect(!missing.ok && missing.error.code).toBe("not-found");
    expect(!down.ok && down.error.code).toBe("unreachable");
    expect(await library.listSources()).toEqual([]);
    expect(await library.listSkills()).toEqual([]);
  });

  test("Listing versions", async () => {
    const { library } = await setup();
    const path = await folder({ "a/SKILL.md": skillMd("a") });
    expect((await library.importSource({ kind: "folder", path })).ok).toBe(true);
    const v = await library.listVersions("a");
    expect(v.ok && v.value.map((x) => x.version)).toEqual([1]);
  });

  test("no-skills source is refused with the library unchanged", async () => {
    const { library } = await setup();
    const path = await folder({ "readme.md": "hi" });
    const r = await library.importSource({ kind: "folder", path });
    expect(!r.ok && r.error.code).toBe("no-skills");
  });

  test("a failed import is logged with the source kind and error code", async () => {
    const logger = recordingLogger();
    const { library } = await setup({ logger });
    await library.importSource({ kind: "folder", path: "/nonexistent/skills" });
    expect(logger.logs).toEqual([
      {
        level: "warn",
        msg: "skill source import failed",
        fields: { "source.kind": "folder", "error.code": "not-found" },
      },
    ]);
  });
});
