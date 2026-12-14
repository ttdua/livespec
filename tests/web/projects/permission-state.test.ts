import { describe, expect, test } from "bun:test";
import type { ForgeRepository } from "@livespec/contracts";
import { permissionState } from "../../../apps/web/src/lib/features/projects/server/permission-state.ts";

const repo = (push: boolean, issues: boolean): ForgeRepository => ({
  repo: { host: "github.com", owner: "acme", name: "api" },
  defaultBranch: "main",
  private: false,
  permissions: { push, issues },
});

describe("permissionState", () => {
  test("both permissions make it selectable", () => {
    expect(permissionState(repo(true, true))).toEqual({ selectable: true, missing: [] });
  });
  test("missing push", () => {
    expect(permissionState(repo(false, true))).toEqual({ selectable: false, missing: ["push"] });
  });
  test("missing issues", () => {
    expect(permissionState(repo(true, false))).toEqual({ selectable: false, missing: ["issues"] });
  });
  test("missing both", () => {
    expect(permissionState(repo(false, false))).toEqual({
      selectable: false,
      missing: ["push", "issues"],
    });
  });
});
