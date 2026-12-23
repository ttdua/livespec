import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installationId, lockedPaths, rootOf } from "../../src/scratch/paths.ts";

let base: string;
const folder = async (name: string) => {
  const path = join(base, name);
  await mkdir(path, { recursive: true });
  return path;
};

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "scratch-paths-")));
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

test("Project under an earlier root", async () => {
  const [old, current, data] = [await folder("old"), await folder("new"), await folder("data")];
  expect(await lockedPaths([current, old], data)).toEqual([current, old, data]);
});

test("Root given through a symbolic link", async () => {
  const [real, data] = [await folder("real"), await folder("data")];
  await symlink(real, join(base, "link"));
  expect(await lockedPaths([join(base, "link")], data)).toEqual([real, data]);
});

test("a missing path is left out", async () => {
  const data = await folder("data");
  expect(await lockedPaths([join(base, "gone")], data)).toEqual([data]);
});

test("a path that cannot be resolved is not left out as if missing", async () => {
  const data = await folder("data");
  await symlink(join(base, "loop"), join(base, "loop"));
  await expect(lockedPaths([join(base, "loop")], data)).rejects.toThrow();
});

test("duplicates are returned once", async () => {
  const [root, data] = [await folder("root"), await folder("data")];
  await symlink(root, join(base, "link"));
  expect(await lockedPaths([root, join(base, "link"), `${root}/`], data)).toEqual([root, data]);
});

test("rootOf picks the deepest root that holds the checkout", () => {
  expect(rootOf("/p/a/b/repo", ["/p", "/p/a/b", "/p/a"])).toBe("/p/a/b");
  expect(rootOf("/p", ["/p"])).toBe("/p");
});

test("rootOf does not match a root that is only a text prefix", () => {
  expect(rootOf("/pq/x", ["/p"])).toBeUndefined();
  expect(rootOf("/x", [])).toBeUndefined();
});

test("installationId is 8 hex characters and differs per data directory", () => {
  expect(installationId("/data/a")).toMatch(/^[0-9a-f]{8}$/);
  expect(installationId("/data/a")).toBe(installationId("/data/a"));
  expect(installationId("/data/a")).not.toBe(installationId("/data/b"));
});
