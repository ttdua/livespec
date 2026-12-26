import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  existingOwnFiles,
  existingPaths,
  readablePaths,
  withoutReplaced,
} from "../../src/sandbox/existing-paths.ts";

const asRoot = process.getuid?.() === 0;

let home: string;

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "existing-paths-")));
  await mkdir(join(home, "folder"));
  await writeFile(join(home, "file"), "x\n");
  await symlink(join(home, "folder"), join(home, "linked-folder"));
  await symlink(join(home, "file"), join(home, "linked-file"));
  await symlink(join(home, "nowhere"), join(home, "dangling"));
});
afterEach(() => rm(home, { recursive: true, force: true }));

const ALL = ["~/folder", "~/file", "~/linked-folder", "~/linked-file", "~/dangling", "~/missing"];

describe("existingPaths", () => {
  test("expands ~/, resolves links, drops what does not exist and repeats", async () => {
    expect(await existingPaths(ALL, home)).toEqual([join(home, "folder"), join(home, "file")]);
  });

  test("takes an absolute path as it is", async () => {
    expect(await existingPaths([join(home, "folder")], "/elsewhere")).toEqual([
      join(home, "folder"),
    ]);
  });
});

describe("readablePaths", () => {
  test("answers a link as written and as its real path, and drops what does not exist", async () => {
    expect(await readablePaths(ALL, home)).toEqual([
      join(home, "folder"),
      join(home, "file"),
      join(home, "linked-folder"),
      join(home, "linked-file"),
    ]);
  });
});

describe("existingOwnFiles", () => {
  test("keeps regular files and drops links and everything else", async () => {
    expect(await existingOwnFiles(ALL, home)).toEqual([join(home, "file")]);
  });

  test("resolves a link above the file", async () => {
    await writeFile(join(home, "folder/lock"), "");
    expect(await existingOwnFiles(["~/linked-folder/lock"], home)).toEqual([
      join(home, "folder/lock"),
    ]);
  });
});

/** Runs `check` while `folder` may not be entered. */
async function whileClosed(folder: string, check: () => Promise<void>): Promise<void> {
  await chmod(folder, 0o000);
  try {
    await check();
  } finally {
    await chmod(folder, 0o755);
  }
}

describe.each([
  ["existingPaths", existingPaths],
  ["readablePaths", readablePaths],
  ["existingOwnFiles", existingOwnFiles],
] as const)("%s and a path that cannot be checked", (_name, collect) => {
  test.skipIf(asRoot)("rejects for a path in a folder that cannot be entered", async () => {
    await writeFile(join(home, "folder/lock"), "");
    await whileClosed(join(home, "folder"), async () => {
      await expect(collect(["~/folder/lock"], home)).rejects.toMatchObject({ code: "EACCES" });
    });
  });

  test("drops a path below a regular file", async () => {
    expect(await collect(["~/file/below"], home)).toEqual([]);
  });
});

describe("withoutReplaced", () => {
  test.skipIf(asRoot)("rejects for a writable folder that cannot be checked", async () => {
    const writable = join(home, "folder/build");
    await mkdir(writable);
    const confinement = {
      lockedPaths: [],
      scratch: home,
      tmp: home,
      writablePaths: [writable],
      writableFiles: [],
    };
    await whileClosed(join(home, "folder"), async () => {
      await expect(withoutReplaced(confinement)).rejects.toMatchObject({ code: "EACCES" });
    });
  });
});
