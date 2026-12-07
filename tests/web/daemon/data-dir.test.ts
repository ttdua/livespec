import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureDataDir, resolveDataDir } from "../../../apps/web/src/lib/server/daemon/data-dir.ts";

describe("resolveDataDir", () => {
  test("LIVESPEC_DATA_DIR overrides the platform default", () => {
    expect(resolveDataDir({ LIVESPEC_DATA_DIR: "/custom/dir" }, "darwin", "/Users/u")).toBe(
      "/custom/dir",
    );
  });

  test("a relative LIVESPEC_DATA_DIR is rejected naming the variable", () => {
    expect(() => resolveDataDir({ LIVESPEC_DATA_DIR: "relative/dir" }, "linux", "/home/u")).toThrow(
      /LIVESPEC_DATA_DIR/,
    );
  });

  test("an empty LIVESPEC_DATA_DIR is treated as unset", () => {
    expect(resolveDataDir({ LIVESPEC_DATA_DIR: "" }, "linux", "/home/u")).toBe(
      "/home/u/.local/share/livespec",
    );
  });

  test("macOS uses Application Support", () => {
    expect(resolveDataDir({}, "darwin", "/Users/u")).toBe(
      "/Users/u/Library/Application Support/livespec",
    );
  });

  test("Linux defaults to ~/.local/share", () => {
    expect(resolveDataDir({}, "linux", "/home/u")).toBe("/home/u/.local/share/livespec");
  });

  test("Linux honours XDG_DATA_HOME", () => {
    expect(resolveDataDir({ XDG_DATA_HOME: "/x" }, "linux", "/home/u")).toBe("/x/livespec");
  });

  test("empty XDG_DATA_HOME is ignored", () => {
    expect(resolveDataDir({ XDG_DATA_HOME: "" }, "linux", "/home/u")).toBe(
      "/home/u/.local/share/livespec",
    );
  });
});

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
