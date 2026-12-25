import { expect, test } from "bun:test";
import {
  issuePath,
  refuseUnlessGone,
} from "../../../apps/web/src/lib/features/settings/remote/invalid-issues.ts";

test("a segment of digits addresses an indexed field", () => {
  expect(issuePath(["models", "1", "name"])).toEqual(["models", 1, "name"]);
});

test("any other segment stays a field name", () => {
  expect(issuePath(["headers", "X-1"])).toEqual(["headers", "X-1"]);
});

test("a refusal of a removed entry is the form's result", () => {
  const issues = [{ path: [], message: "This decider no longer exists.", gone: true as const }];
  expect(refuseUnlessGone(issues)).toEqual({ gone: "This decider no longer exists." });
});

test("any other refusal refuses the form", () => {
  const issues = [{ path: ["url"], message: "must be a valid URL" }];
  expect(() => refuseUnlessGone(issues)).toThrow();
});
