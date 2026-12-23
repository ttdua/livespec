import { describe, expect, test } from "bun:test";
import type { ResolvedSet } from "../../src/domain/values.ts";
import { buildRecord, itemsFor } from "../../src/server/record.ts";
import { request } from "./test-support.ts";

const cand = (name: string, kind: "shared" | "workflow") => ({
  name,
  kind,
  version: kind === "shared" ? 2 : null,
  contentHash: `h-${name}`,
});

describe("record", () => {
  const set: ResolvedSet = {
    skills: [cand("p", "workflow"), cand("a", "shared")],
    shadowed: [cand("tdd", "shared")],
  };

  test("itemsFor keeps the set order, then appends shadowed items", () => {
    const items = itemsFor(set, [
      { name: "p", path: "/x/p", outcome: "delivered", reason: null },
      { name: "a", path: null, outcome: "not-delivered", reason: "path-exists" },
    ]);
    expect(items.map((i) => [i.position, i.name, i.outcome, i.reason, i.path])).toEqual([
      [0, "p", "delivered", null, "/x/p"],
      [1, "a", "not-delivered", "path-exists", null],
      [2, "tdd", "not-delivered", "shadowed-by-pack", null],
    ]);
    expect(items[1]).toMatchObject({ kind: "shared", version: 2, contentHash: "h-a" });
    expect(items[0]).toMatchObject({ kind: "workflow", version: null });
  });

  test("buildRecord carries the request, items, warnings and time", () => {
    const at = new Date("2026-12-11T10:00:00Z");
    const items = itemsFor(set, [
      { name: "p", path: null, outcome: "delivered", reason: null },
      { name: "a", path: null, outcome: "delivered", reason: null },
    ]);
    const warnings = [{ code: "skill-collision" as const, skill: "a" }];
    const rec = buildRecord(
      request({
        delivery: "project-dir",
        worktreeDir: "/wt",
        phaseKind: "build",
        pack: { versionId: "v1", phaseId: "define" },
      }),
      items,
      warnings,
      at,
    );
    expect(rec).toMatchObject({
      method: "project-dir",
      worktreeDir: "/wt",
      phaseKind: "build",
      packVersionId: "v1",
      createdAt: at,
      warnings,
    });
    expect(rec.items).toEqual(items);
    expect(buildRecord(request(), [], [], at)).toMatchObject({
      phaseKind: null,
      packVersionId: null,
      worktreeDir: null,
    });
  });
});
