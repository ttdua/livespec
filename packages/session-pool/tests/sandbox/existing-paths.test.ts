import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  existingOwnFiles,
  existingPaths,
  readablePaths,
} from "../../src/sandbox/existing-paths.ts";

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
