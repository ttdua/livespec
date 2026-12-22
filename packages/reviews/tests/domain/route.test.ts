import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { route, type RouteInput } from "../../src/domain/route.ts";

const api = idOf("unit", "api");
const ui = idOf("unit", "ui");
const form = idOf("unit", "form");
const units = [
  { unitId: api, files: ["src/api.ts"] },
  { unitId: ui, files: ["apps/web/src/routes/", "src/api.ts"] },
];
const base: RouteInput = {
  category: "defect",
  severity: "major",
  subject: { kind: "change" },
  units,
};

describe("route", () => {
  test("defect at a unit file reopens that unit", () => {
    expect(route({ ...base, path: "src/api.ts" }).route).toEqual({
      kind: "reopen-unit",
      unitId: api,
    });
  });
  test("decision is a question, out-of-scope a follow-up", () => {
    expect(route({ ...base, category: "decision" }).route).toEqual({ kind: "question" });
    expect(route({ ...base, category: "out-of-scope", path: "src/api.ts" }).route).toEqual({
      kind: "follow-up",
    });
  });
  test("lowered-standards is critical and continues as a defect", () => {
    const out = route({ ...base, category: "lowered-standards", severity: "minor", path: "x.ts" });
    expect(out).toEqual({ route: { kind: "fix-here" }, severity: "critical" });
  });
  test("lowered-standards at a unit file reopens the unit as critical", () => {
    const out = route({
      ...base,
      category: "lowered-standards",
      severity: "minor",
      path: "src/api.ts",
    });
    expect(out).toEqual({ route: { kind: "reopen-unit", unitId: api }, severity: "critical" });
  });
  test("out-of-scope in a unit round is a follow-up", () => {
    const subject = { kind: "unit", unitId: form } as const;
    expect(route({ ...base, subject, category: "out-of-scope", path: "src/api.ts" }).route).toEqual(
      { kind: "follow-up" },
    );
  });
  test("defect at no unit file is fix-here", () => {
    expect(route({ ...base, path: "other.ts" }).route).toEqual({ kind: "fix-here" });
    expect(route(base).route).toEqual({ kind: "fix-here" });
  });
  test("unit round routes defects to its own unit, decisions to question", () => {
    const subject = { kind: "unit", unitId: form } as const;
    expect(route({ ...base, subject, path: "src/api.ts" }).route).toEqual({
      kind: "reopen-unit",
      unitId: form,
    });
    expect(route({ ...base, subject, category: "decision" }).route).toEqual({ kind: "question" });
  });
  test("directory entry matches files under it", () => {
    const out = route({ ...base, path: "apps/web/src/routes/+page.svelte" });
    expect(out.route).toEqual({ kind: "reopen-unit", unitId: ui });
  });
  test("leading ./ is stripped and the first unit in plan order wins", () => {
    expect(route({ ...base, path: "./src/api.ts" }).route).toEqual({
      kind: "reopen-unit",
      unitId: api,
    });
  });
});
