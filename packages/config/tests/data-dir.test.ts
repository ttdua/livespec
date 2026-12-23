import { describe, expect, test } from "bun:test";
import { ConfigError } from "../src/errors.ts";
import { resolveDataDir } from "../src/data-dir.ts";

describe("resolveDataDir", () => {
  test("LIVESPEC_DATA_DIR overrides the platform default", () => {
    expect(resolveDataDir({ LIVESPEC_DATA_DIR: "/custom/dir" }, "darwin", "/Users/u")).toBe(
      "/custom/dir",
    );
  });

  test("a relative LIVESPEC_DATA_DIR is rejected naming the variable", () => {
    const run = () => resolveDataDir({ LIVESPEC_DATA_DIR: "relative/dir" }, "linux", "/home/u");
    expect(run).toThrow(ConfigError);
    expect(run).toThrow("LIVESPEC_DATA_DIR: must be an absolute path");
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
