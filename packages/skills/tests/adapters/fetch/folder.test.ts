import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile, truncate } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_SOURCE_BYTES, MAX_SOURCE_FILES } from "../../../src/domain/values.ts";
import { createSourceFetcher } from "../../../src/adapters/fetch/index.ts";
import { folderFetcher } from "../../../src/adapters/fetch/folder.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "skills-folder-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const paths = (r: Awaited<ReturnType<typeof folderFetcher.fetch>>) =>
  r.ok ? r.value.files.map((f) => f.path).toSorted() : r.error.code;

describe("folder fetcher", () => {
  test("Relative folder is refused", async () => {
    const r = await folderFetcher.fetch({ kind: "folder", path: "skills/mine" });
    expect(!r.ok && r.error.code).toBe("invalid-source");
  });

  test("missing folder is not-found", async () => {
    const r = await folderFetcher.fetch({ kind: "folder", path: join(dir, "nope") });
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("reads files with posix paths and a null revision; skips .git", async () => {
    await mkdir(join(dir, "a/b"), { recursive: true });
    await mkdir(join(dir, ".git"));
    await writeFile(join(dir, "a/SKILL.md"), "x");
    await writeFile(join(dir, "a/b/c.txt"), "y");
    await writeFile(join(dir, ".git/config"), "z");
    const r = await folderFetcher.fetch({ kind: "folder", path: dir });
    expect(paths(r)).toEqual(["a/SKILL.md", "a/b/c.txt"]);
    expect(r.ok && r.value.revision).toBeNull();
  });

  test("Links are not followed", async () => {
    const outside = await mkdtemp(join(tmpdir(), "skills-outside-"));
    try {
      await writeFile(join(outside, "s"), "secret");
      await mkdir(join(dir, "a"));
      await writeFile(join(dir, "a/SKILL.md"), "x");
      await symlink(join(outside, "s"), join(dir, "a/secret"));
      await symlink(outside, join(dir, "a/dirlink"));
      const r = await folderFetcher.fetch({ kind: "folder", path: dir });
      expect(paths(r)).toEqual(["a/SKILL.md"]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test("a root symlink to a folder is followed", async () => {
    const real = await mkdtemp(join(tmpdir(), "skills-real-"));
    try {
      await writeFile(join(real, "SKILL.md"), "x");
      const link = join(dir, "link");
      await symlink(real, link);
      const r = await folderFetcher.fetch({ kind: "folder", path: link });
      expect(paths(r)).toEqual(["SKILL.md"]);
    } finally {
      await rm(real, { recursive: true, force: true });
    }
  });

  test("a total over MAX_SOURCE_BYTES is too-large", async () => {
    await truncate(join(dir, "big"), MAX_SOURCE_BYTES + 1).catch(async () => {
      await writeFile(join(dir, "big"), "");
      await truncate(join(dir, "big"), MAX_SOURCE_BYTES + 1);
    });
    const r = await folderFetcher.fetch({ kind: "folder", path: dir });
    expect(!r.ok && r.error.code).toBe("too-large");
  });

  test("more than MAX_SOURCE_FILES files is too-large", async () => {
    await mkdir(join(dir, "m"));
    const writeBatch = (start: number) =>
      Promise.all(
        Array.from({ length: Math.min(500, MAX_SOURCE_FILES + 1 - start) }, (_, j) =>
          writeFile(join(dir, "m", `f${start + j}`), ""),
        ),
      );
    for (let i = 0; i <= MAX_SOURCE_FILES; i += 500) await writeBatch(i);
    const r = await folderFetcher.fetch({ kind: "folder", path: dir });
    expect(!r.ok && r.error.code).toBe("too-large");
  });

  test.skipIf(process.getuid?.() === 0)("an unreadable root is unreachable", async () => {
    await writeFile(join(dir, "f"), "x");
    await chmod(dir, 0o000);
    try {
      const r = await folderFetcher.fetch({ kind: "folder", path: dir });
      expect(!r.ok && r.error.code).toBe("unreachable");
    } finally {
      await chmod(dir, 0o755);
    }
  });

  test.skipIf(process.getuid?.() === 0)("an unreadable nested folder is unreachable", async () => {
    await mkdir(join(dir, "sub"));
    await writeFile(join(dir, "sub/f"), "x");
    await chmod(join(dir, "sub"), 0o000);
    try {
      const r = await folderFetcher.fetch({ kind: "folder", path: dir });
      expect(!r.ok && r.error.code).toBe("unreachable");
      expect(!r.ok && r.error.message).toContain("sub");
    } finally {
      await chmod(join(dir, "sub"), 0o755);
    }
  });

  test("Fetch failures are named through the dispatcher", async () => {
    const fetcher = createSourceFetcher();
    const missing = await fetcher.fetch({ kind: "folder", path: join(dir, "nope") });
    const repo = await fetcher.fetch({
      kind: "git",
      url: "https://127.0.0.1:1/x.git",
      ref: "main",
    });
    await truncate(join(dir, "big"), 0).catch(() => writeFile(join(dir, "big"), ""));
    await truncate(join(dir, "big"), MAX_SOURCE_BYTES + 1);
    const big = await fetcher.fetch({ kind: "folder", path: dir });
    expect([missing, repo, big].map((r) => !r.ok && r.error.code)).toEqual([
      "not-found",
      "unreachable",
      "too-large",
    ]);
  });
});
