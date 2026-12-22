import { idOf } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { changedPaths } from "../../src/domain/diff.ts";

describe("changedPaths", () => {
  test("equal objects have no changes", () => {
    expect(changedPaths({ a: 1, b: { c: 2 } }, { a: 1, b: { c: 2 } })).toEqual([]);
  });
  test("sorted dotted leaf paths", () => {
    const before = { z: 1, limits: { totalSessions: 8, shapingSessions: 2 } };
    const after = { z: 2, limits: { totalSessions: 9, shapingSessions: 2 } };
    expect(changedPaths(before, after)).toEqual(["limits.totalSessions", "z"]);
  });
  test("orchestratorModel is one leaf", () => {
    const a = { orchestratorModel: { agentId: idOf("agent", "x"), modelId: "m" } };
    const b = { orchestratorModel: { agentId: idOf("agent", "y"), modelId: "m" } };
    expect(changedPaths(a, b)).toEqual(["orchestratorModel"]);
    const c = { orchestratorModel: { agentId: idOf("agent", "x"), modelId: "n" } };
    expect(changedPaths(a, c)).toEqual(["orchestratorModel"]);
    expect(changedPaths(a, a)).toEqual([]);
    const reordered = { orchestratorModel: { modelId: "m", agentId: idOf("agent", "x") } };
    expect(changedPaths(a, reordered)).toEqual([]);
  });
});
