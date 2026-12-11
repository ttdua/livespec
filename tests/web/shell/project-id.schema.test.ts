import { expect, test } from "bun:test";
import { projectIdSchema } from "../../../apps/web/src/lib/features/shell/schemas/project-id.schema.ts";

const passes = async (input: unknown) =>
  (await projectIdSchema["~standard"].validate(input)).issues === undefined;

test("projectIdSchema: empty string and non-string fail, non-empty string passes", async () => {
  expect(await passes("")).toBe(false);
  expect(await passes(1)).toBe(false);
  expect(await passes(undefined)).toBe(false);
  expect(await passes("p1")).toBe(true);
});
