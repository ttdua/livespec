import { describe, expect, test } from "bun:test";
import { TOOLCHAIN_READS, toolchainCaches } from "../../src/index.ts";

const SHARED = [".cargo/registry", ".cargo/git", "go/pkg/mod", ".bun/install/cache", ".npm"];
const below = (path: string) => `~/${path}`;

const WRITE = {
  darwin: [
    ...SHARED,
    "Library/Caches/go-build",
    "Library/Caches/pip",
    "Library/Caches/pnpm",
    "Library/pnpm/store",
    ".cache/uv",
  ],
  linux: [
    ...SHARED,
    ".cache/go-build",
    ".cache/pip",
    ".cache/pnpm",
    ".local/share/pnpm/store",
    ".cache/uv",
  ],
};

const LOCK_FILES = [".package-cache", ".package-cache-mutate", ".global-cache"];

describe.each(["darwin", "linux"] as const)("toolchain folders on %s", (platform) => {
  test("the caches and cargo's lock files are written", () => {
    expect(toolchainCaches(platform)).toEqual({
      write: WRITE[platform].map(below),
      writeFiles: LOCK_FILES.map((name) => below(`.cargo/${name}`)),
    });
  });

  test("no writable folder is, or holds, a program folder", () => {
    const holds = (folder: string, path: string) =>
      path === folder || path.startsWith(`${folder}/`);
    for (const written of toolchainCaches(platform).write) {
      for (const read of TOOLCHAIN_READS) {
        expect({ written, read, holds: holds(written, read) }).toEqual({
          written,
          read,
          holds: false,
        });
        if (read !== "~/.bun") expect(holds(read, written)).toBe(false);
      }
    }
  });
});

test("the program folders are the ones that are only read", () => {
  expect(TOOLCHAIN_READS).toEqual(
    [".cargo/bin", ".cargo/config.toml", ".rustup", ".bun", "go/bin", ".local/share/uv"].map(below),
  );
});
