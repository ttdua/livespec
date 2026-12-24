import { expect, test } from "bun:test";
import { issuePath } from "../../../apps/web/src/lib/features/settings/remote/invalid-issues.ts";

test("a segment of digits addresses an indexed field", () => {
  expect(issuePath(["models", "1", "name"])).toEqual(["models", 1, "name"]);
});

test("any other segment stays a field name", () => {
  expect(issuePath(["headers", "X-1"])).toEqual(["headers", "X-1"]);
});
