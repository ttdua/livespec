import { describe, expect, test } from "bun:test";
import { editLines, inferTags, parseEdits, type ClassificationEdit } from "@livespec/units/edits";
import { unitOf } from "../testing/builders.ts";

const api = unitOf("api", {
  classification: {
    difficulty: "medium",
    tags: ["backend", "data"],
    buildMode: "inline",
    buildModeBy: "rules",
  },
});
const edit: ClassificationEdit = {
  unit: api.id,
  difficulty: "medium",
  tags: ["backend", "data"],
  buildMode: "inline",
};

const pathsOf = (raw: unknown) => {
  const parsed = parseEdits(raw);
  if (parsed.ok) throw new Error("accepted");
  expect(parsed.error.code).toBe("invalid-edits");
  const issues = parsed.error.details?.["issues"] as readonly { path: string }[];
  return issues.map((i) => i.path);
};

describe("parseEdits", () => {
  test("accepts whole edits, and no edits at all", () => {
    expect(parseEdits([edit])).toEqual({ ok: true, value: [edit] });
    expect(parseEdits(undefined)).toEqual({ ok: true, value: [] });
  });

  test("refuses a duplicate unit", () => {
    expect(pathsOf([edit, { ...edit, difficulty: "high" }])).toEqual(["1.unit"]);
  });

  test("refuses an unknown key", () => {
    expect(pathsOf([{ ...edit, buildModeBy: "user" }])).toEqual(["0.buildModeBy"]);
  });

  test("refuses an unknown tag", () => {
    expect(pathsOf([{ ...edit, tags: ["backend", "magic"] }])).toEqual(["0.tags.1"]);
  });

  test("refuses a repeated tag", () => {
    expect(pathsOf([{ ...edit, tags: ["backend", "data", "backend"] }])).toEqual(["0.tags.2"]);
  });

  test("refuses a patch and a value that is no list", () => {
    expect(pathsOf([{ unit: api.id, difficulty: "high" }])).toEqual(["0.tags", "0.buildMode"]);
    expect(pathsOf(null)).toEqual([""]);
  });
});

describe("editLines", () => {
  test("gives the changed fields only", () => {
    expect(editLines(api, { ...edit, difficulty: "high", buildMode: "subagent" })).toEqual([
      "Difficulty: high",
      "Build mode: subagent",
    ]);
    expect(editLines(api, { ...edit, tags: ["backend"] })).toEqual(["Tags: backend"]);
    expect(editLines(api, edit)).toEqual([]);
  });

  test("says none when every tag is removed", () => {
    expect(editLines(api, { ...edit, tags: [] })).toEqual(["Tags: none"]);
  });

  test("tags in another order are no change", () => {
    expect(editLines(api, { ...edit, tags: ["data", "backend"] })).toEqual([]);
  });

  test("the entry infers the tags of files", () => {
    expect(inferTags(["web/Button.svelte"])).toEqual(["frontend"]);
  });
});
