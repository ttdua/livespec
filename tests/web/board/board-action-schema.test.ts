import { expect, test } from "bun:test";
import * as v from "valibot";
import { boardActionSchema } from "../../../apps/web/src/lib/features/board/schemas/board-action.schema.ts";

const valid = { projectId: "p-1", changeId: "c-1" };
const accepts = (input: unknown) => v.safeParse(boardActionSchema, input).success;

test("accepts well-formed ids", () => {
  expect(accepts(valid)).toBe(true);
});

test("rejects empty, blank and control-character ids", () => {
  expect(accepts({ ...valid, projectId: "" })).toBe(false);
  expect(accepts({ ...valid, changeId: "c 1" })).toBe(false);
  expect(accepts({ ...valid, changeId: "c\u00001" })).toBe(false);
});

test("rejects ids longer than 200 characters", () => {
  expect(accepts({ ...valid, changeId: "c".repeat(200) })).toBe(true);
  expect(accepts({ ...valid, changeId: "c".repeat(201) })).toBe(false);
});

test("rejects unknown fields", () => {
  expect(accepts({ ...valid, extra: 1 })).toBe(false);
});
