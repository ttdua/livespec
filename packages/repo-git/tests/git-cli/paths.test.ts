import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalPath } from "../../src/git-cli/paths.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "paths-")));
mkdirSync(join(base, "real"));
symlinkSync(join(base, "real"), join(base, "link"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe("canonicalPath", () => {
  test("resolves a symlinked directory", async () => {
    expect(await canonicalPath(join(base, "link"))).toBe(join(base, "real"));
  });

  test("keeps the missing tail under a symlinked ancestor", async () => {
    expect(await canonicalPath(join(base, "link", "a", "b"))).toBe(join(base, "real", "a", "b"));
  });

  test("normalises dot segments", async () => {
    expect(await canonicalPath(join(base, "real", "x", "..", "y"))).toBe(join(base, "real", "y"));
  });
});
