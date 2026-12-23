import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, realpath, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireOwnCopy } from "../../src/scratch/own-copy.ts";
import { removeTree } from "../../src/scratch/remove-tree.ts";

const EXCLUDE_LIMIT_BYTES = 1024 * 1024;

/** Root passes every mode and access list check, so these tests would prove nothing. */
const asRoot = process.getuid?.() === 0;

let work: string;

beforeEach(async () => {
  work = await realpath(await mkdtemp(join(tmpdir(), "own-copy-")));
  for (const name of ["info", "objects", "refs"]) {
    await mkdir(join(work, ".git", name), { recursive: true });
  }
  await writeFile(join(work, ".git/HEAD"), "ref: refs/heads/main\n");
});
afterEach(async () => {
  await removeTree(work);
});

test("a copy with its own git folder is accepted", async () => {
  await requireOwnCopy(work);
});

const searched = [".git", ".git/objects", ".git/refs"];

test.skipIf(asRoot).each(searched)("%s without the search bit is refused", async (name) => {
  await chmod(join(work, name), 0o600);
  await expect(requireOwnCopy(work)).rejects.toThrow();
});

// The mode looks right; only asking the system, as git does, shows the denial.
test.skipIf(process.platform !== "darwin" || asRoot).each(searched)(
  "%s that an access list closes to search is refused",
  async (name) => {
    const denied = Bun.spawnSync(["/bin/chmod", "+a", "everyone deny search", join(work, name)]);
    expect(denied.exitCode).toBe(0);
    try {
      await expect(requireOwnCopy(work)).rejects.toThrow();
    } finally {
      Bun.spawnSync(["/bin/chmod", "-N", join(work, name)]);
    }
  },
);

test("an exclude file at the size limit is accepted, a larger one refused", async () => {
  const exclude = join(work, ".git/info/exclude");
  await writeFile(exclude, "");
  await truncate(exclude, EXCLUDE_LIMIT_BYTES);
  await requireOwnCopy(work);
  await truncate(exclude, EXCLUDE_LIMIT_BYTES + 1);
  await expect(requireOwnCopy(work)).rejects.toThrow(
    "the exclude file of the working copy was replaced",
  );
});
