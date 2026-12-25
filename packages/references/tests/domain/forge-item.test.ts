import { expect, test } from "bun:test";
import { forgeItemOf, MAX_FORGE_ITEM_NUMBER } from "../../src/index.ts";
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
  ["issue", ""],
  ["issue", "abc"],
  ["issue", "-3"],
  ["issue", "1.5"],
  ["issue", "NaN"],
  ["issue", " 30"],
  ["issue", "1e3"],
  ["issue", "030"],
  ["change", "12"],
] as const)("Other ids name no item: %s/%s", (kind, id) => {
  expect(forgeItemOf(ref(kind, id))).toBeUndefined();
});

test("the largest item number is the last one that names an item", () => {
  expect(forgeItemOf(ref("issue", String(MAX_FORGE_ITEM_NUMBER)))?.number).toBe(999_999_999);
  expect(forgeItemOf(ref("issue", String(MAX_FORGE_ITEM_NUMBER + 1)))).toBeUndefined();
});
