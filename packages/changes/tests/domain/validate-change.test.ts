import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { validateNewChange } from "../../src/domain/validate-change.ts";

const valid = { projectId: "p1", base: "add-login", context: { summary: "Do it" } };
const paths = (input: unknown): string[] => {
  const r = validateNewChange(input);
  return r.ok ? [] : r.error.details.issues.map((i) => i.path);
};

describe("validateNewChange", () => {
  test("applies defaults", () => {
    const r = validateNewChange(valid);
    expect(r).toEqual({
      ok: true,
      value: {
        projectId: idOf("project", "p1"),
        base: "add-login",
        priority: "normal",
        dependsOn: [],
        context: { summary: "Do it", references: [], notes: [] },
      },
    });
  });
  test("keeps optional fields", () => {
    const r = validateNewChange({
      ...valid,
      priority: "urgent",
      dependsOn: ["c1"],
      followUpOf: "c0",
      shapingId: "s1",
      key: "shaping:s1:0",
    });
    expect(r.ok && r.value.key).toBe("shaping:s1:0");
    expect(r.ok && r.value.dependsOn).toEqual([idOf("change", "c1")]);
  });
  test("a bad name is reported at name", () => {
    expect(paths({ ...valid, base: "Add_Login" })).toEqual(["name"]);
  });
  test("a name over 41 characters is reported", () => {
    expect(paths({ ...valid, base: "a".repeat(42) })).toEqual(["name"]);
  });
  test("empty summary", () => {
    expect(paths({ ...valid, context: { summary: " " } })).toEqual(["context.summary"]);
  });
  test("unknown priority", () => {
    expect(paths({ ...valid, priority: "asap" })).toEqual(["priority"]);
  });
  test("a name field instead of base is unknown and the base is missing", () => {
    const { base: _base, ...rest } = valid;
    expect(paths({ ...rest, name: "add-login" }).toSorted()).toEqual(["name", "name"]);
    const r = validateNewChange({ ...rest, name: "add-login" });
    expect(r.ok ? [] : r.error.details.issues.map((i) => i.message)).toContain("unknown field");
  });
  test("unknown field", () => {
    expect(paths({ ...valid, kind: "bug" })).toEqual(["kind"]);
    expect(paths({ ...valid, context: { summary: "x", extra: 1 } })).toEqual(["context.extra"]);
  });
  test("every problem is reported together", () => {
    const got = paths({ base: "X", priority: "no", context: { summary: "" }, extra: 1 });
    expect(got.toSorted()).toEqual(["context.summary", "extra", "name", "priority", "projectId"]);
  });
  test("non-object input", () => {
    expect(validateNewChange(null).ok).toBe(false);
  });
});
