import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, lstat, mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chmodFolderItself } from "../../src/scratch/folder.ts";

let base: string;

const mode = async (path: string) => (await lstat(path)).mode & 0o777;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "scratch-folder-")));
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

test("changes the mode of a folder", async () => {
  await mkdir(join(base, "own"));
  await chmodFolderItself(join(base, "own"), 0o500);
  expect(await mode(join(base, "own"))).toBe(0o500);
});

test("refuses a link and leaves its target alone", async () => {
  const target = join(base, "target");
  await mkdir(target);
  await chmod(target, 0o555);
  await symlink(target, join(base, "link"));
  await expect(chmodFolderItself(join(base, "link"), 0o700)).rejects.toThrow();
  expect(await mode(target)).toBe(0o555);
});
