import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import {
  decisionBodySchema,
  requirementBodySchema,
} from "../../../apps/web/src/lib/features/specs/schemas/spec-body.schema.ts";

const extras = { badges: [{ changeId: "c1", name: "add-x" }], history: [] };

describe("spec body schemas", () => {
  test("requirement keeps the scenario's then lines", () => {
    const body = v.parse(requirementBodySchema, {
      kind: "requirement",
      text: "T",
      scenarios: [JSON.parse('{"name":"S","when":["a"],"then":["b"]}')],
      ...extras,
    });
    expect(body.scenarios[0]?.then).toEqual(["b"]);
  });

  test("a body of another kind is refused", () => {
    expect(v.safeParse(decisionBodySchema, { kind: "product", text: "T", ...extras }).success).toBe(
      false,
    );
  });
});
