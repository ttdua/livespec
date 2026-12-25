import { describe, expect, test } from "bun:test";
import type { GitErrorCode } from "@livespec/contracts";
import { mapGitError } from "../../src/git-cli/errors.ts";

const table: [string, GitErrorCode][] = [
  ["fatal: a branch named 'x' already exists", "exists"],
  ["fatal: destination path 'd' already exists and is not an empty directory.", "exists"],
  ["fatal: not a git repository", "not-found"],
  ["fatal: invalid reference: x", "not-found"],
  ["fatal: Authentication failed for 'http://h/r.git'", "unauthorized"],
  ["The requested URL returned error: 401", "unauthorized"],
  ["The requested URL returned error: 403", "unauthorized"],
  ["could not read Username for 'http://h': terminal prompts disabled", "unauthorized"],
  [" ! [rejected] x -> x (non-fast-forward)", "rejected"],
  ["remote: Repository not found.", "not-found"],
  ["The requested URL returned error: 404", "not-found"],
  ["fatal: working trees containing submodules cannot be moved or removed", "dirty"],
  ["fatal: 'x' contains modified or untracked files, use --force to delete it", "dirty"],
  ["fatal: cannot remove a locked working tree;\nuse 'remove -f -f' to override", "dirty"],
  ["fatal: cannot remove a locked working tree, lock reason: already exists", "dirty"],
  ["fatal: something odd", "failed"],
];

describe("mapGitError", () => {
  for (const [stderr, code] of table) {
    test(`${stderr} -> ${code}`, () => {
      expect(mapGitError(stderr)).toBe(code);
    });
  }

  test("uses the fallback for unknown text", () => {
    expect(mapGitError("boom", "dirty")).toBe("dirty");
  });

  test("matches case-insensitively", () => {
    expect(mapGitError("FATAL: ALREADY EXISTS")).toBe("exists");
  });
});

describe("mapGitError ordering", () => {
  test("a fast-forward refusal is not a rejected push", () => {
    expect(mapGitError("fatal: Not possible to fast-forward, aborting.")).toBe("not-fast-forward");
  });
});
