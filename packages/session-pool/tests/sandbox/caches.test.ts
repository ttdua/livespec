import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openableCaches } from "../../src/sandbox/caches.ts";

let home: string;

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "caches-")));
  await mkdir(join(home, "closed/cache"), { recursive: true });
  await writeFile(join(home, "closed/lock"), "");
});
afterEach(() => rm(home, { recursive: true, force: true }));

describe("openableCaches", () => {
  test("leaves out a cache that is missing", async () => {
    const caches = {
      write: ["~/closed/cache", "~/missing"],
      writeFiles: ["~/closed/lock", "~/missing.lock"],
    };
    expect(await openableCaches(caches, home, [])).toEqual({
      write: [join(home, "closed/cache")],
      writeFiles: [join(home, "closed/lock")],
    });
  });

  test.skipIf(process.getuid?.() === 0).each([
    ["folder", { write: ["~/closed/cache"], writeFiles: [] }],
    ["lock file", { write: [], writeFiles: ["~/closed/lock"] }],
  ])("rejects for a cache %s that cannot be checked", async (_kind, caches) => {
    await chmod(join(home, "closed"), 0o000);
    try {
      await expect(openableCaches(caches, home, [])).rejects.toMatchObject({ code: "EACCES" });
    } finally {
      await chmod(join(home, "closed"), 0o755);
    }
  });
});
