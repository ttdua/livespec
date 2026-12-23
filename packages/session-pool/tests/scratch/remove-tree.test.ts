import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeTree } from "../../src/scratch/remove-tree.ts";

/** Root passes every mode and access list check, so these tests would prove nothing. */
const asRoot = process.getuid?.() === 0;

let base: string;
let tree: string;
let outside: string;

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );
const mode = async (path: string) => (await lstat(path)).mode & 0o777;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "remove-tree-")));
  tree = join(base, "tree");
  outside = join(base, "outside");
  await mkdir(tree);
  await mkdir(outside);
  await writeFile(join(outside, "keep"), "x");
  await chmod(outside, 0o555);
});
afterEach(async () => {
  await chmod(outside, 0o755);
  await rm(base, { recursive: true, force: true });
});

test.skipIf(asRoot)("Read-only files are removed", async () => {
  const closed = join(tree, "cache/closed");
  const sealed = join(tree, "cache/sealed");
  await mkdir(closed, { recursive: true });
  await mkdir(sealed);
  await writeFile(join(closed, "file"), "x");
  await writeFile(join(sealed, "file"), "x");
  await chmod(join(closed, "file"), 0o444);
  await chmod(closed, 0o555);
  await chmod(sealed, 0o000);
  await chmod(join(tree, "cache"), 0o555);
  await removeTree(tree);
  expect(await exists(tree)).toBe(false);
});

test("Links are not followed", async () => {
  await symlink(outside, join(tree, "folder-link"));
  await symlink(join(outside, "keep"), join(tree, "file-link"));
  await removeTree(tree);
  expect(await exists(tree)).toBe(false);
  expect(await readdir(outside)).toEqual(["keep"]);
  expect(await mode(outside)).toBe(0o555);
});

test("a path that is a link loses only the link", async () => {
  const link = join(base, "link");
  await symlink(outside, link);
  await removeTree(link);
  expect(await exists(link)).toBe(false);
  expect(await readdir(outside)).toEqual(["keep"]);
  expect(await mode(outside)).toBe(0o555);
});

test("a missing path is fine", async () => {
  await removeTree(join(base, "gone/deeper"));
});

test("two calls at once on the same tree both resolve", async () => {
  for (let i = 0; i < 20; i += 1) {
    const folder = join(tree, `d${i}`, "inner");
    await mkdir(folder, { recursive: true });
    await Promise.all([1, 2, 3, 4, 5].map((n) => writeFile(join(folder, `f${n}`), "x")));
  }
  await Promise.all([removeTree(tree), removeTree(tree), removeTree(tree)]);
  expect(await exists(tree)).toBe(false);
});

// The walk cannot read this folder's attributes, but `rm` can still remove it.
test.skipIf(process.platform !== "darwin" || asRoot)(
  "a folder the walk cannot open does not stop the removal",
  async () => {
    const shut = join(tree, "shut");
    await mkdir(shut);
    expect(Bun.spawnSync(["/bin/chmod", "+a", "everyone deny readattr", shut]).exitCode).toBe(0);
    await removeTree(tree);
    expect(await exists(tree)).toBe(false);
  },
);
