import { expect, test } from "bun:test";
import { forgeItemOf } from "../../src/domain/forge-item.ts";
import type { Reference } from "../../src/domain/reference.ts";

const ref = (kind: Reference["kind"], id: string): Reference => ({ kind, id, version: 1 });

test("Issue reference names an item", () => {
  expect(forgeItemOf(ref("issue", "12"))).toEqual({ kind: "issue", number: 12 });
  expect(forgeItemOf(ref("pull-request", "999999999"))?.number).toBe(999_999_999);
});

test.each([
  ["issue", "legacy"],
  ["issue", "012"],
  ["issue", "0"],
  ["issue", "1234567890"],
  ["change", "12"],
] as const)("Other ids name no item: %s/%s", (kind, id) => {
  expect(forgeItemOf(ref(kind, id))).toBeUndefined();
});
