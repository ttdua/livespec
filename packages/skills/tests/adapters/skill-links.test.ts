import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SkillLinkSpec } from "../../src/domain/values.ts";
import { fsSkillLinks } from "../../src/adapters/skill-links.ts";

let dir: string;
let wt: string;
let target: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "skills-links-"));
  wt = join(dir, "wt");
  target = join(dir, "store", "x");
  await mkdir(wt, { recursive: true });
  await mkdir(target, { recursive: true });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const spec = (rel = ".agents/skills/x", to = target): SkillLinkSpec => ({
  skill: "x",
  linkPath: join(wt, rel),
  target: to,
  excludePattern: `/${rel}`,
});

describe("fsSkillLinks", () => {
  test("created makes the parents and a symlink to the target", async () => {
    expect(await fsSkillLinks(join(dir, "store")).link(spec())).toBe("created");
    expect(await readlink(join(wt, ".agents/skills/x"))).toBe(target);
  });

  test("a second call gives in-place", async () => {
    const links = fsSkillLinks(join(dir, "store"));
    await links.link(spec());
    expect(await links.inspect(spec())).toBe("ours");
    expect(await links.link(spec())).toBe("in-place");
  });

  test("a user folder at the path gives path-exists and stays unchanged", async () => {
    await mkdir(join(wt, ".agents/skills/x"), { recursive: true });
    await writeFile(join(wt, ".agents/skills/x/mine"), "m");
    const links = fsSkillLinks(join(dir, "store"));
    expect(await links.inspect(spec())).toBe("occupied");
    expect(await links.link(spec())).toBe("path-exists");
    expect(await readdir(join(wt, ".agents/skills/x"))).toEqual(["mine"]);
  });

  test("a symlink to another target gives path-exists", async () => {
    await mkdir(join(wt, ".agents/skills"), { recursive: true });
    await symlink(join(dir, "elsewhere"), join(wt, ".agents/skills/x"), "dir");
    expect(await fsSkillLinks(join(dir, "store")).link(spec())).toBe("path-exists");
  });

  test("a link into the versions folder is replaced by the new target", async () => {
    const old = join(dir, "store", "v", "old", "x");
    await mkdir(old, { recursive: true });
    await mkdir(join(wt, ".agents/skills"), { recursive: true });
    await symlink(old, join(wt, ".agents/skills/x"), "dir");
    const links = fsSkillLinks(join(dir, "store"));
    expect(await links.inspect(spec())).toBe("stale");
    expect(await links.link(spec())).toBe("created");
    expect(await readlink(join(wt, ".agents/skills/x"))).toBe(target);
  });

  test("a missing path is free", async () => {
    expect(await fsSkillLinks(join(dir, "store")).inspect(spec())).toBe("free");
  });

  test("parent path that is a file yields link-failed", async () => {
    await writeFile(join(wt, ".agents"), "file");
    const links = fsSkillLinks(join(dir, "store"));
    expect(await links.inspect(spec())).toBe("blocked");
    expect(await links.link(spec())).toBe("link-failed");
  });

  test("Symlinked parent is not followed", async () => {
    const outside = join(dir, "outside");
    await mkdir(outside);
    await mkdir(join(wt, ".agents"));
    await symlink(outside, join(wt, ".agents/skills"), "dir");
    const links = fsSkillLinks(join(dir, "store"));
    expect(await links.inspect(spec())).toBe("blocked");
    expect(await links.link(spec())).toBe("link-failed");
    expect(await readdir(outside)).toEqual([]);
  });

  test.skipIf(process.getuid?.() === 0)("Place that cannot be checked", async () => {
    const closed = join(wt, ".agents");
    await mkdir(closed);
    await chmod(closed, 0o000);
    try {
      const links = fsSkillLinks(join(dir, "store"));
      expect(await links.inspect(spec())).toBe("blocked");
      expect(await links.link(spec())).toBe("link-failed");
    } finally {
      await chmod(closed, 0o755);
    }
  });

  test.skipIf(process.getuid?.() === 0)("Worktree that cannot be checked", async () => {
    await mkdir(join(wt, "below"));
    await chmod(wt, 0o000);
    try {
      const links = fsSkillLinks(join(dir, "store"));
      await expect(links.isDirectory(join(wt, "below"))).rejects.toMatchObject({ code: "EACCES" });
    } finally {
      await chmod(wt, 0o755);
    }
  });

  test("isDirectory is true for a folder, false for a missing path or a file", async () => {
    const links = fsSkillLinks(join(dir, "store"));
    expect(await links.isDirectory(wt)).toBe(true);
    expect(await links.isDirectory(join(wt, "nope"))).toBe(false);
    await writeFile(join(wt, "f"), "");
    expect(await links.isDirectory(join(wt, "f"))).toBe(false);
  });
});

describe("fsSkillLinks re-check", () => {
  test("a parent swapped for a symlink after inspect is never written through", async () => {
    const outside = join(dir, "outside");
    await mkdir(outside);
    const links = fsSkillLinks(join(dir, "store"));
    expect(await links.inspect(spec())).toBe("free");
    await mkdir(join(wt, ".agents"));
    await symlink(outside, join(wt, ".agents/skills"), "dir");
    expect(await links.link(spec())).toBe("link-failed");
    expect(await readdir(outside)).toEqual([]);
  });
});
