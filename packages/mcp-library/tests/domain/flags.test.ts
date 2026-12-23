import { describe, expect, test } from "bun:test";
import { isForgeName } from "../../src/domain/flags.ts";

describe("isForgeName", () => {
  test("flags forge names", () => {
    for (const n of ["github", "GitLab-MCP", "mcp_git", "gh", "forgejo"]) {
      expect(isForgeName(n)).toBe(true);
    }
  });
  test("does not flag lookalikes", () => {
    for (const n of ["digital", "notes", "gitter"]) expect(isForgeName(n)).toBe(false);
  });
});
