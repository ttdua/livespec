import { describe, expect, test } from "bun:test";
import { toJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import {
  forbiddenParameter,
  lenientObjectPath,
  type JsonSchema,
} from "../../src/domain/parameter-rules.ts";

const schema = (entries: v.ObjectEntries): JsonSchema => ({
  ...toJsonSchema(v.strictObject(entries), { errorMode: "ignore" }),
});

describe("forbiddenParameter", () => {
  const decisions: [string, v.ObjectEntries, string][] = [
    ["answer", { answer: v.string() }, "answer"],
    ["approvalState", { approvalState: v.string() }, "approvalState"],
    ["review_outcome", { review_outcome: v.string() }, "review_outcome"],
    [
      "nested array item",
      { items: v.array(v.strictObject({ approved_by: v.string() })) },
      "items[].approved_by",
    ],
    [
      "union branch",
      { x: v.union([v.strictObject({ answers: v.string() }), v.string()]) },
      "x.answers",
    ],
    ["APPROVE", { APPROVE: v.string() }, "APPROVE"],
  ];
  for (const [name, entries, key] of decisions) {
    test(`refuses decision parameter: ${name}`, () => {
      expect(forbiddenParameter(schema(entries))).toEqual({ key, rule: "decision" });
    });
  }

  const scopes: [string, v.ObjectEntries, string][] = [
    ["projectId", { projectId: v.string() }, "projectId"],
    ["change_id", { change_id: v.string() }, "change_id"],
    ["repo", { repo: v.string() }, "repo"],
    ["nested project", { filters: v.strictObject({ project: v.string() }) }, "filters.project"],
    ["task-id", { "task-id": v.string() }, "task-id"],
    ["Role", { Role: v.string() }, "Role"],
  ];
  for (const [name, entries, key] of scopes) {
    test(`refuses scope parameter: ${name}`, () => {
      expect(forbiddenParameter(schema(entries))).toEqual({ key, rule: "scope" });
    });
  }

  test("refuses through $defs", () => {
    const s: JsonSchema = {
      type: "object",
      properties: { x: { $ref: "#/$defs/X" } },
      $defs: { X: { type: "object", properties: { approval: {} } } },
    };
    expect(forbiddenParameter(s)?.rule).toBe("decision");
  });

  test("terminates on recursive $ref", () => {
    const s: JsonSchema = {
      type: "object",
      properties: { n: { $ref: "#/$defs/N" } },
      $defs: { N: { type: "object", properties: { n: { $ref: "#/$defs/N" } } } },
    };
    expect(forbiddenParameter(s)).toBeUndefined();
  });

  test("allows legitimate parameters", () => {
    const ok: v.ObjectEntries[] = [
      { question: v.string(), candidates: v.array(v.strictObject({ consequence: v.string() })) },
      { reference: v.string() },
      { projects_count: v.number() },
      { reproach: v.string() },
    ];
    for (const entries of ok) expect(forbiddenParameter(schema(entries))).toBeUndefined();
  });
});

describe("lenientObjectPath", () => {
  test("walks $defs and definitions", () => {
    const strict = { type: "object", additionalProperties: false };
    const loose = { type: "object" };
    expect(lenientObjectPath({ ...strict, $defs: { a: strict } })).toBeUndefined();
    expect(lenientObjectPath({ ...strict, $defs: { a: loose } })).toBe("$defs.a");
    expect(lenientObjectPath({ ...strict, definitions: { b: loose } })).toBe("definitions.b");
  });
});
