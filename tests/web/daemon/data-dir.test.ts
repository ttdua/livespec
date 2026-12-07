import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureDataDir } from "../../../apps/web/src/lib/server/daemon/data-dir.ts";

describe("ensureDataDir", () => {
  test("creates a missing nested directory with mode 0700", async () => {
    const root = await mkdtemp(join(tmpdir(), "livespec-data-"));
    try {
      const dir = join(root, "a", "b", "livespec");
      await ensureDataDir(dir);
      const info = await stat(dir);
      expect(info.isDirectory()).toBe(true);
      expect(info.mode & 0o777).toBe(0o700);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
