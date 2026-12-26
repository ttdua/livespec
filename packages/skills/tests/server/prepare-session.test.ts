import { afterEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import { fsAgentSkillScanner } from "../../src/adapters/agent-skill-scanner.ts";
import { bunSkillCodec } from "../../src/adapters/codec.ts";
import { makeWritable } from "../../src/adapters/fs-util.ts";
import { StaticSkillScanner } from "../fakes/skill-scanner.ts";
import { file, must, skillMd } from "../testing/files.ts";
import {
  agentId,
  buildLibrary,
  importSkills,
  projectId,
  recordingLogger,
  recordingPack,
  request,
  sessionId,
  tempFolder,
  writeFolder,
  type BuiltLibrary,
} from "./test-support.ts";

/** Records the skill paths pi is created with, then delegates to the scripted session. */
class RecordingSessions {
  skillPaths: readonly string[] = [];
  private readonly inner = new ScriptedAgentSession();

  create(req: Parameters<ScriptedAgentSession["create"]>[0]) {
    this.skillPaths = req.skillPaths;
    return this.inner.create(req);
  }
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).toReversed()) await c();
});

async function setup(
  skills: Record<string, string> = { "a/SKILL.md": skillMd("a"), "b/SKILL.md": skillMd("b") },
  overrides: Parameters<typeof buildLibrary>[0] = {},
) {
  const built: BuiltLibrary = await buildLibrary(overrides);
  cleanups.push(() => built.dispose());
  const path = await importSkills(built.library, skills);
  cleanups.push(() => rm(path, { recursive: true, force: true }));
  return { ...built, path };
}

const packSkill = (name: string) => ({
  name,
  description: "d",
  files: [file("SKILL.md", skillMd(name)), file("notes.md", "n")],
});
const PACK = { versionId: "v1", phaseId: "define" };

describe("prepareSession", () => {
  test("pi receives the skills through --skill", async () => {
    const { library } = await setup();
    const r = await library.prepareSession(request());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sessions = new RecordingSessions();
    const created = await sessions.create({
      sessionId: sessionId("s1"),
      agentId: agentId("ag"),
      model: { agentId: agentId("ag"), modelId: "m" },
      effort: "medium",
      cwd: "/work",
      role: "implementer",
      tools: [],
      skillPaths: r.value.skillPaths,
      mcpServers: [],
    });
    expect(created.ok).toBe(true);
    const received = sessions.skillPaths;
    expect(received).toEqual(r.value.skillPaths);
    expect(received).toHaveLength(2);
    expect(received.map((p) => p.split("/").at(-1))).toEqual(["a", "b"]);
    for (const p of received) {
      expect(isAbsolute(p)).toBe(true);
      expect((await stat(join(p, "SKILL.md"))).isFile()).toBe(true);
    }
    expect(r.value.links).toEqual([]);
    expect(r.value.inlineText).toBe("");
  });
  test("Pack skills come first", async () => {
    const pack = recordingPack({
      v1: { define: { implementer: [packSkill("spec-driven-development")] } },
    });
    const { library } = await setup(undefined, { pack });
    const r = await library.prepareSession(request({ pack: PACK }));
    expect(r.ok && r.value.record.items.map((i) => i.name)).toEqual([
      "spec-driven-development",
      "a",
      "b",
    ]);
    expect(r.ok && r.value.skillPaths.map((p) => p.split("/").at(-1))).toEqual([
      "spec-driven-development",
      "a",
      "b",
    ]);
  });

  test("Session without a pack", async () => {
    const pack = recordingPack({});
    const { library } = await setup({ "a/SKILL.md": skillMd("a") }, { pack });
    const r = await library.prepareSession(request({ role: "scout" }));
    expect(r.ok && r.value.record.items.map((i) => i.name)).toEqual(["a"]);
    expect(pack.calls).toHaveLength(0);
  });

  test("Pack version not found", async () => {
    const { library } = await setup(undefined, { pack: recordingPack({}) });
    const r = await library.prepareSession(request({ pack: PACK }));
    expect(!r.ok && r.error.code).toBe("pack-not-found");
    const rec = await library.deliveryFor(sessionId("s1"));
    expect(!rec.ok && rec.error.code).toBe("not-found");
  });

  test("a pack skill with an invalid name is invalid-skill", async () => {
    const pack = recordingPack({
      v1: {
        define: {
          implementer: [
            { name: "Bad_Name", description: "d", files: [file("SKILL.md", skillMd("Bad_Name"))] },
          ],
        },
      },
    });
    const { library } = await setup(undefined, { pack });
    const r = await library.prepareSession(request({ pack: PACK }));
    expect(!r.ok && r.error.code).toBe("invalid-skill");
    expect((await library.deliveryFor(sessionId("s1"))).ok).toBe(false);
  });

  test("Pack skill shadows a shared skill", async () => {
    const pack = recordingPack({ v1: { define: { implementer: [packSkill("a")] } } });
    const { library } = await setup(undefined, { pack });
    const r = await library.prepareSession(request({ pack: PACK }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const items = r.value.record.items;
    expect(items.map((i) => [i.name, i.kind, i.outcome, i.reason])).toEqual([
      ["a", "workflow", "delivered", null],
      ["b", "shared", "delivered", null],
      ["a", "shared", "not-delivered", "shadowed-by-pack"],
    ]);
    expect(r.value.skillPaths).toHaveLength(2);
  });

  test("Disabled skill is not delivered", async () => {
    const dir = await tempFolder({});
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const wtFor = async (n: string) => {
      const d = join(dir, n);
      await mkdir(d, { recursive: true });
      return d;
    };
    const { library } = await setup();
    await library.setProjectSkill(projectId("p1"), "a", { enabled: false });
    const flag = await library.prepareSession(
      request({ sessionId: sessionId("f"), delivery: "flag" }),
    );
    const proj = await library.prepareSession(
      request({
        sessionId: sessionId("d"),
        delivery: "project-dir",
        worktreeDir: await wtFor("wt"),
      }),
    );
    const inline = await library.prepareSession(
      request({ sessionId: sessionId("i"), delivery: "inline" }),
    );
    if (!flag.ok || !proj.ok || !inline.ok) throw new Error("prepare failed");
    expect(flag.value.skillPaths.map((p) => p.split("/").at(-1))).toEqual(["b"]);
    expect(proj.value.links.map((l) => l.skill)).toEqual(["b", "b"]);
    expect(inline.value.inlineText).not.toContain('name="a"');
    expect(inline.value.inlineText).toContain('name="b"');
    for (const r of [flag, proj, inline]) {
      expect(r.value.record.items.some((i) => i.name === "a" && i.outcome === "delivered")).toBe(
        false,
      );
    }
  });

  test("Disable is per project", async () => {
    const { library } = await setup();
    await library.setProjectSkill(projectId("p1"), "a", { enabled: false });
    const one = await library.prepareSession(request({ sessionId: sessionId("s1") }));
    const two = await library.prepareSession(
      request({ sessionId: sessionId("s2"), projectId: projectId("p2") }),
    );
    expect(one.ok && one.value.record.items.map((i) => i.name)).toEqual(["b"]);
    expect(two.ok && two.value.record.items.map((i) => i.name)).toEqual(["a", "b"]);
  });

  test("Role limit", async () => {
    const { library } = await setup({ "ui/SKILL.md": skillMd("ui-style") });
    await library.setProjectSkill(projectId("p1"), "ui-style", {
      enabled: true,
      roles: ["implementer"],
    });
    const impl = await library.prepareSession(
      request({ sessionId: sessionId("s1"), role: "implementer" }),
    );
    const rev = await library.prepareSession(
      request({ sessionId: sessionId("s2"), role: "reviewer" }),
    );
    expect(impl.ok && impl.value.record.items.map((i) => i.name)).toEqual(["ui-style"]);
    expect(rev.ok && rev.value.record.items).toEqual([]);
  });

  test("Running session keeps its versions after an update", async () => {
    const { library, path } = await setup({ "a/SKILL.md": skillMd("a") });
    const first = await library.prepareSession(request({ sessionId: sessionId("s1") }));
    if (!first.ok) throw new Error("prepare failed");
    const before = await readFile(join(must(first.value.skillPaths[0]), "SKILL.md"), "utf8");
    await writeFolder(path, { "a/SKILL.md": skillMd("a", "Version two") });
    const [source] = await library.listSources();
    await library.updateSource(must(source).id);
    const again = await library.prepareSession(request({ sessionId: sessionId("s1") }));
    const s2 = await library.prepareSession(request({ sessionId: sessionId("s2") }));
    expect(again.ok && again.value.skillPaths).toEqual(first.value.skillPaths);
    expect(again.ok && again.value.record.items[0]?.version).toBe(1);
    expect(await readFile(join(must(first.value.skillPaths[0]), "SKILL.md"), "utf8")).toBe(before);
    expect(s2.ok && s2.value.record.items[0]?.version).toBe(2);
  });

  test("Prepare is repeatable across restarts", async () => {
    const collide = new StaticSkillScanner(["a"]);
    const one = await setup({ "a/SKILL.md": skillMd("a") }, { scanner: collide });
    const first = await one.library.prepareSession(request());
    const second = await buildLibrary({ store: one.store, root: one.root, scanner: collide });
    const again = await second.library.prepareSession(request());
    expect(again).toEqual(first);
    expect(first.ok && first.value.record.warnings).toHaveLength(1);
  });

  test("Equal sessions share paths", async () => {
    const { library } = await setup();
    const one = await library.prepareSession(request({ sessionId: sessionId("s1") }));
    const two = await library.prepareSession(request({ sessionId: sessionId("s2") }));
    expect(one.ok && two.ok && two.value.skillPaths).toEqual(one.ok ? one.value.skillPaths : []);
  });

  test("Missing folder is restored", async () => {
    const { library } = await setup({ "a/SKILL.md": skillMd("a") });
    const first = await library.prepareSession(request());
    if (!first.ok) throw new Error("prepare failed");
    const folder = must(first.value.skillPaths[0]);
    await makeWritable(join(folder, ".."));
    await rm(join(folder, ".."), { recursive: true });
    const again = await library.prepareSession(request());
    expect(again.ok && again.value.skillPaths).toEqual([folder]);
    expect(await readFile(join(folder, "SKILL.md"), "utf8")).toBe(skillMd("a"));
  });

  test("Missing worktree is refused", async () => {
    const { library } = await setup();
    const none = await library.prepareSession(request({ delivery: "project-dir" }));
    const gone = await library.prepareSession(
      request({ delivery: "project-dir", worktreeDir: "/nonexistent/wt" }),
    );
    expect(!none.ok && none.error.code).toBe("invalid-request");
    expect(!gone.ok && gone.error.code).toBe("invalid-request");
    expect((await library.deliveryFor(sessionId("s1"))).ok).toBe(false);
  });

  test("Collision is warned once", async () => {
    const { library } = await setup(
      { "tdd/SKILL.md": skillMd("tdd") },
      {
        scanner: new StaticSkillScanner(["tdd"]),
      },
    );
    await library.prepareSession(request());
    const again = await library.prepareSession(request());
    expect(again.ok && again.value.record.items[0]?.outcome).toBe("delivered");
    expect(again.ok && again.value.record.warnings).toEqual([
      { code: "skill-collision", skill: "tdd" },
    ]);
    const stored = await library.deliveryFor(sessionId("s1"));
    expect(stored.ok && stored.value.warnings).toHaveLength(1);
  });

  test.skipIf(process.getuid?.() === 0)("One unreadable folder", async () => {
    const home = await mkdtemp(join(tmpdir(), "skills-home-"));
    cleanups.push(() => rm(home, { recursive: true, force: true }));
    await writeFolder(home, {
      ".claude/skills/hidden/SKILL.md": skillMd("hidden"),
      ".agents/skills/tdd/SKILL.md": skillMd("tdd"),
    });
    const logger = recordingLogger();
    const scanner = fsAgentSkillScanner({
      home,
      skillsRoot: join(home, "library"),
      codec: bunSkillCodec,
      logger,
    });
    const { library } = await setup({ "tdd/SKILL.md": skillMd("tdd") }, { scanner, logger });
    const closed = join(home, ".claude/skills");
    await chmod(closed, 0o000);
    try {
      const r = await library.prepareSession(request());
      if (!r.ok) throw new Error(`prepare failed: ${r.error.code}`);
      expect(r.value.record.items.map((i) => [i.name, i.outcome])).toEqual([["tdd", "delivered"]]);
      expect(r.value.record.warnings).toEqual([{ code: "skill-collision", skill: "tdd" }]);
      expect(logger.logs.filter((l) => l.level === "warn")).toEqual([
        {
          level: "warn",
          msg: "agent skills not read",
          fields: { folder: "home .claude/skills", code: "EACCES" },
        },
      ]);
    } finally {
      await chmod(closed, 0o755);
    }
  });

  test("Record after flag delivery", async () => {
    const pack = recordingPack({ v1: { define: { implementer: [packSkill("p")] } } });
    const { library, path } = await setup({ "a/SKILL.md": skillMd("a") }, { pack });
    await writeFolder(path, { "a/SKILL.md": skillMd("a", "two") });
    const [source] = await library.listSources();
    await library.updateSource(must(source).id);
    const r = await library.prepareSession(request({ pack: PACK }));
    if (!r.ok) throw new Error("prepare failed");
    const stored = await library.deliveryFor(sessionId("s1"));
    expect(stored.ok && stored.value).toEqual(r.value.record);
    expect(r.value.record.method).toBe("flag");
    expect(r.value.record.items.map((i) => [i.name, i.kind, i.version, i.outcome])).toEqual([
      ["p", "workflow", null, "delivered"],
      ["a", "shared", 2, "delivered"],
    ]);
    expect(r.value.record.items.every((i) => i.path !== null)).toBe(true);
  });

  test("concurrent prepare of one session stores one record", async () => {
    const { library } = await setup({ "a/SKILL.md": skillMd("a") });
    const [x, y] = await Promise.all([
      library.prepareSession(request()),
      library.prepareSession(request()),
    ]);
    expect(x).toEqual(y);
    expect(x.ok).toBe(true);
  });

  test("a second prepare of s1 with another method is invalid-request", async () => {
    const { library } = await setup({ "a/SKILL.md": skillMd("a") });
    await library.prepareSession(request());
    const r = await library.prepareSession(request({ delivery: "inline" }));
    expect(!r.ok && r.error.code).toBe("invalid-request");
  });
});
