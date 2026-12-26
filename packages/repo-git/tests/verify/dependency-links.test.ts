import { afterEach, expect, test } from "bun:test";
import { chmod, lstat, mkdir, mkdtemp, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fsDependencyLinker,
  RecordingDependencyLinker,
} from "../../src/verify/dependency-links.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "verify-links-"));
  dirs.push(root);
  const from = join(root, "from");
  const to = join(root, "to");
  await mkdir(join(from, "node_modules/pkg"), { recursive: true });
  await writeFile(join(from, "node_modules/pkg/index.js"), "x");
  await mkdir(join(from, ".venv"));
  await mkdir(to);
  return { from, to };
}

const NAMES = ["node_modules", ".venv", "vendor"];

test("links existing dependency folders and skips missing ones", async () => {
  const { from, to } = await setup();
  expect(await fsDependencyLinker.link(from, to, NAMES)).toEqual(["node_modules", ".venv"]);
  expect((await lstat(join(to, "node_modules"))).isSymbolicLink()).toBe(true);
  expect(await readlink(join(to, "node_modules"))).toBe(join(from, "node_modules"));
  await expect(lstat(join(to, "vendor"))).rejects.toThrow();
});

test("an existing target is left alone", async () => {
  const { from, to } = await setup();
  await mkdir(join(to, "node_modules"));
  await symlink(from, join(to, ".venv"));
  expect(await fsDependencyLinker.link(from, to, NAMES)).toEqual([]);
  expect((await lstat(join(to, "node_modules"))).isDirectory()).toBe(true);
});

test("recording linker records and links nothing", async () => {
  const linker = new RecordingDependencyLinker();
  expect(await linker.link("/a", "/b", NAMES)).toEqual([]);
  expect(linker.calls).toEqual([{ from: "/a", to: "/b", names: NAMES }]);
});

test.skipIf(process.getuid?.() === 0)(
  "a dependency folder that cannot be checked rejects",
  async () => {
    const { from, to } = await setup();
    await chmod(from, 0o000);
    try {
      await expect(fsDependencyLinker.link(from, to, NAMES)).rejects.toMatchObject({
        code: "EACCES",
      });
    } finally {
      await chmod(from, 0o700);
    }
  },
);

test("a missing source folder links nothing", async () => {
  const { from, to } = await setup();
  expect(await fsDependencyLinker.link(join(from, "gone"), to, NAMES)).toEqual([]);
});
