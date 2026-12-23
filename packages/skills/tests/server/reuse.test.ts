import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readlink, rm, lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err } from "@livespec/contracts";
import { makeWritable } from "../../src/adapters/fs-util.ts";
import { StaticSkillScanner } from "../fakes/skill-scanner.ts";
import type { LinkExcludes } from "../../src/ports.ts";
import { must, skillMd } from "../testing/files.ts";
import { reuseSession } from "../../src/server/reuse.ts";
import {
  buildLibrary,
  importSkills,
  request,
  sessionId,
  type BuiltLibrary,
} from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).toReversed()) await c();
});

async function setup(overrides: Parameters<typeof buildLibrary>[0] = {}) {
  const built: BuiltLibrary = await buildLibrary(overrides);
  cleanups.push(() => built.dispose());
  const path = await importSkills(built.library, { "a/SKILL.md": skillMd("a") });
  cleanups.push(() => rm(path, { recursive: true, force: true }));
  const wt = await mkdtemp(join(tmpdir(), "skills-reuse-"));
  cleanups.push(() => rm(wt, { recursive: true, force: true }));
  return { ...built, wt };
}

const exists = (p: string) =>
  lstat(p).then(
    () => true,
    () => false,
  );

describe("reuseSession", () => {
  test("Project-dir links are restored on reuse", async () => {
    const { library, wt } = await setup({ scanner: new StaticSkillScanner(["a"]) });
    const req = request({ delivery: "project-dir", worktreeDir: wt });
    const first = await library.prepareSession(req);
    if (!first.ok) throw new Error("prepare failed");
    await rm(join(wt, ".agents"), { recursive: true });
    await rm(join(wt, ".claude"), { recursive: true });
    const again = await library.prepareSession(req);
    expect(again.ok && again.value).toEqual(first.value);
    const target = must(first.value.links[0]).target;
    expect(await readlink(join(wt, ".agents/skills/a"))).toBe(target);
    expect(await readlink(join(wt, ".claude/skills/a"))).toBe(target);
    const stored = await library.deliveryFor(sessionId("s1"));
    expect(stored.ok && stored.value).toEqual(first.value.record);
    expect(first.value.record.warnings).toHaveLength(1);
  });

  test("reuse re-materialises a missing folder", async () => {
    const { library, deps } = await setup();
    const first = await library.prepareSession(request());
    if (!first.ok) throw new Error("prepare failed");
    const folder = must(first.value.skillPaths[0]);
    await makeWritable(join(folder, ".."));
    await rm(join(folder, ".."), { recursive: true });
    const again = await reuseSession(deps, first.value.record, request());
    expect(again.ok && again.value.skillPaths).toEqual([folder]);
    expect(await exists(join(folder, "SKILL.md"))).toBe(true);
  });

  test("reuse throws when the pinned skill has no stored files", async () => {
    const { library, deps } = await setup();
    const first = await library.prepareSession(request());
    if (!first.ok) throw new Error("prepare failed");
    const hash = must(first.value.record.items[0]).contentHash;
    await deps.db.deleteFrom("skill_files").where("content_hash", "=", hash).execute();
    await expect(reuseSession(deps, first.value.record, request())).rejects.toThrow(hash);
  });

  test("reuse of inline re-reads the text from the stored files", async () => {
    const { library, deps } = await setup();
    const req = request({ delivery: "inline" });
    const first = await library.prepareSession(req);
    if (!first.ok) throw new Error("prepare failed");
    const again = await reuseSession(deps, first.value.record, req);
    expect(again.ok && again.value.inlineText).toBe(first.value.inlineText);
    expect(first.value.inlineText).toContain('<skill name="a">');
  });

  test("reuse adds no warning when the paths are taken", async () => {
    const { library, deps, wt } = await setup();
    await mkdir(join(wt, ".claude/skills/a"), { recursive: true });
    const req = request({ delivery: "project-dir", worktreeDir: wt });
    const first = await library.prepareSession(req);
    if (!first.ok) throw new Error("prepare failed");
    expect(first.value.record.warnings).toHaveLength(1);
    const again = await reuseSession(deps, first.value.record, req);
    expect(again.ok && again.value.record.warnings).toEqual(first.value.record.warnings);
    expect(
      await library.deliveryFor(sessionId("s1")).then((r) => r.ok && r.value.warnings),
    ).toHaveLength(1);
  });

  test("reuse with failing excludes gives exclude-failed and writes no link", async () => {
    const { library, deps, wt } = await setup();
    const req = request({ delivery: "project-dir", worktreeDir: wt });
    const first = await library.prepareSession(req);
    if (!first.ok) throw new Error("prepare failed");
    await rm(join(wt, ".agents"), { recursive: true });
    await rm(join(wt, ".claude"), { recursive: true });
    const excludes: LinkExcludes = { add: async () => err(domainError("failed", "no git")) };
    const again = await reuseSession({ ...deps, excludes }, first.value.record, req);
    expect(!again.ok && again.error.code).toBe("exclude-failed");
    expect(await exists(join(wt, ".agents"))).toBe(false);
    expect(await exists(join(wt, ".claude"))).toBe(false);
  });

  test("a different method or worktree is invalid-request", async () => {
    const { library, deps, wt } = await setup();
    const req = request({ delivery: "project-dir", worktreeDir: wt });
    const first = await library.prepareSession(req);
    if (!first.ok) throw new Error("prepare failed");
    const method = await reuseSession(deps, first.value.record, request({ delivery: "flag" }));
    const dir = await reuseSession(deps, first.value.record, { ...req, worktreeDir: "/elsewhere" });
    expect(!method.ok && method.error.code).toBe("invalid-request");
    expect(!dir.ok && dir.error.code).toBe("invalid-request");
  });
});
