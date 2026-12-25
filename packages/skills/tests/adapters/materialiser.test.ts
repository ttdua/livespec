import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeWritable } from "../testing/make-writable.ts";
import { createMaterialiser } from "../../src/adapters/materialiser.ts";

const root0 = () => mkdtemp(join(tmpdir(), "skills-mat-"));
const enc = (s: string) => new TextEncoder().encode(s);
const files = [
  { path: "SKILL.md", bytes: enc("hello") },
  { path: "sub/a.txt", bytes: enc("a") },
];
const asRoot = process.getuid?.() === 0;
const mode = async (p: string) => (await stat(p)).mode & 0o777;

let root: string;
beforeEach(async () => {
  root = await root0();
});
afterEach(async () => {
  await makeWritable(root);
  await rm(root, { recursive: true, force: true });
});

describe("materialiser", () => {
  test("returns <root>/v/<hash>/<name> with the files", async () => {
    const dir = await createMaterialiser(root).ensure({ name: "x", contentHash: "h1", files });
    expect(dir).toBe(join(root, "v", "h1", "x"));
    expect(await Bun.file(join(dir, "sub/a.txt")).text()).toBe("a");
  });

  test.skipIf(asRoot)("Materialised files are read-only", async () => {
    const dir = await createMaterialiser(root).ensure({ name: "x", contentHash: "h1", files });
    expect(await mode(join(dir, "SKILL.md"))).toBe(0o444);
    expect(await mode(dir)).toBe(0o555);
    expect(await mode(join(dir, "sub"))).toBe(0o555);
    expect(await mode(join(root, "v", "h1"))).toBe(0o555);
    await expect(writeFile(join(dir, "SKILL.md"), "x")).rejects.toMatchObject({ code: "EACCES" });
  });

  test("a second ensure returns the same path without rewriting", async () => {
    const m = createMaterialiser(root);
    const a = await m.ensure({ name: "x", contentHash: "h1", files });
    const before = (await stat(join(a, "SKILL.md"))).mtimeMs;
    await Bun.sleep(15);
    const b = await m.ensure({ name: "x", contentHash: "h1", files });
    expect(b).toBe(a);
    expect((await stat(join(b, "SKILL.md"))).mtimeMs).toBe(before);
  });

  test("Missing folder is restored", async () => {
    const m = createMaterialiser(root);
    const a = await m.ensure({ name: "x", contentHash: "h1", files });
    await makeWritable(join(root, "v"));
    await rm(join(root, "v", "h1"), { recursive: true });
    expect(await m.ensure({ name: "x", contentHash: "h1", files })).toBe(a);
    expect(await Bun.file(join(a, "SKILL.md")).text()).toBe("hello");
  });

  test("stale temp folder does not block materialise", async () => {
    await mkdir(join(root, "v", ".tmp-h1-stale", "x"), { recursive: true });
    await writeFile(join(root, "v", ".tmp-h1-stale", "x", "junk"), "j");
    const dir = await createMaterialiser(root).ensure({ name: "x", contentHash: "h1", files });
    expect(await readdir(dir)).not.toContain("junk");
  });

  test("concurrent ensure calls both return the path and leave no temp folder", async () => {
    const m = createMaterialiser(root);
    const spec = { name: "x", contentHash: "h1", files };
    const [a, b] = await Promise.all([m.ensure(spec), m.ensure(spec), m.ensure(spec)]);
    expect(a).toBe(b);
    expect((await readdir(join(root, "v"))).filter((n) => n.startsWith(".tmp-h1-"))).toEqual([]);
    expect(await Bun.file(join(a, "SKILL.md")).text()).toBe("hello");
  });

  test("a lost rename removes the temp folder and returns the existing path", async () => {
    const m = createMaterialiser(root);
    await mkdir(join(root, "v", "h1", "other"), { recursive: true });
    await writeFile(join(root, "v", "h1", "other", "f"), "f");
    const dir = await m.ensure({ name: "x", contentHash: "h1", files });
    expect(dir).toBe(join(root, "v", "h1", "x"));
    expect((await readdir(join(root, "v"))).filter((n) => n.startsWith(".tmp-"))).toEqual([]);
  });
});

describe("materialiser locked winner", () => {
  test.skipIf(asRoot)(
    "a rename onto a locked winner folder returns the existing path",
    async () => {
      const m = createMaterialiser(root);
      // A winner that is already locked: on macOS a rename onto it fails with EACCES.
      const winner = await m.ensure({ name: "other", contentHash: "h1", files });
      const dir = await m.ensure({ name: "x", contentHash: "h1", files });
      expect(dir).toBe(join(root, "v", "h1", "x"));
      expect(winner).toBe(join(root, "v", "h1", "other"));
      expect((await readdir(join(root, "v"))).filter((n) => n.startsWith(".tmp-"))).toEqual([]);
    },
  );
});

describe("materialiser reuse", () => {
  test.skipIf(asRoot)("a version folder that cannot be checked rejects ensure", async () => {
    const closed = join(root, "v", "h1");
    await mkdir(closed, { recursive: true });
    await chmod(closed, 0o000);
    try {
      await expect(
        createMaterialiser(root).ensure({ name: "x", contentHash: "h1", files }),
      ).rejects.toMatchObject({ code: "EACCES" });
    } finally {
      await chmod(closed, 0o755);
    }
  });

  test.skipIf(asRoot)("an existing unlocked folder is locked by ensure", async () => {
    await mkdir(join(root, "v", "h1", "x"), { recursive: true });
    await writeFile(join(root, "v", "h1", "x", "SKILL.md"), "hello");
    const dir = await createMaterialiser(root).ensure({ name: "x", contentHash: "h1", files });
    expect(await mode(join(dir, "SKILL.md"))).toBe(0o444);
    expect(await mode(dir)).toBe(0o555);
  });
});

describe("materialiser cleanup", () => {
  test("a rename that fails for another reason leaves no temp folder", async () => {
    await mkdir(join(root, "v"), { recursive: true });
    await writeFile(join(root, "v", "h3"), "not a folder");
    await expect(
      createMaterialiser(root).ensure({ name: "x", contentHash: "h3", files }),
    ).rejects.toThrow();
    expect((await readdir(join(root, "v"))).filter((n) => n.startsWith(".tmp-"))).toEqual([]);
  });

  test("a failed write leaves no temp folder and rethrows", async () => {
    const clash = [
      { path: "a", bytes: enc("file") },
      { path: "a/b", bytes: enc("nested") },
    ];
    await expect(
      createMaterialiser(root).ensure({ name: "x", contentHash: "h2", files: clash }),
    ).rejects.toThrow();
    const left = await readdir(join(root, "v"));
    expect(left.filter((n) => n.startsWith(".tmp-"))).toEqual([]);
  });
});
