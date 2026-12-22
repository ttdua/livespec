import { afterEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { skillMd } from "../testing/files.ts";
import {
  buildLibrary,
  recordingLogger,
  recordingTracer,
  request,
  tempFolder,
  type BuiltLibrary,
} from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function setup() {
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const built: BuiltLibrary = await buildLibrary({ tracer, logger });
  cleanups.push(() => built.dispose());
  return { ...built, tracer, logger };
}

describe("traced library", () => {
  test("Refused import is traced", async () => {
    const { library, tracer, logger } = await setup();
    const path = await tempFolder({ "readme.md": "x" });
    cleanups.push(() => rm(path, { recursive: true, force: true }));
    const r = await library.importSource({ kind: "folder", path });
    expect(!r.ok && r.error.code).toBe("no-skills");
    const span = tracer.spans.find((s) => s.name === "skills.importSource");
    expect(span?.attributes["error.code"]).toBe("no-skills");
    expect(logger.logs).toContainEqual({
      level: "warn",
      msg: "skill source import failed",
      fields: { "source.kind": "folder", "error.code": "no-skills" },
    });
  });

  test("every command runs in a span named skills.<command>", async () => {
    const { library, tracer } = await setup();
    const path = await tempFolder({ "a/SKILL.md": skillMd("a") });
    cleanups.push(() => rm(path, { recursive: true, force: true }));
    await library.importSource({ kind: "folder", path });
    await library.updateSource(1);
    await library.listSources();
    await library.listSkills();
    await library.listVersions("a");
    await library.listAllVersions();
    await library.projectSkills(request().projectId);
    await library.setProjectSkill(request().projectId, "a", { enabled: false });
    await library.prepareSession(request());
    await library.deliveryFor(request().sessionId);
    expect(new Set(tracer.spans.map((s) => s.name))).toEqual(
      new Set([
        "skills.importSource",
        "skills.updateSource",
        "skills.listSources",
        "skills.listSkills",
        "skills.listVersions",
        "skills.listAllVersions",
        "skills.projectSkills",
        "skills.setProjectSkill",
        "skills.prepareSession",
        "skills.deliveryFor",
      ]),
    );
  });

  test("a refused command that is not an import records error.code without a log", async () => {
    const { library, tracer, logger } = await setup();
    await library.listVersions("nope");
    expect(
      tracer.spans.find((s) => s.name === "skills.listVersions")?.attributes["error.code"],
    ).toBe("skill-not-found");
    expect(logger.logs).toEqual([]);
  });
});
