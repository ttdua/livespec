import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import {
  refreshForgeItemsSchema,
  resolveForgeItemArgSchema,
} from "../../../apps/web/src/lib/features/references/schemas/references.schema.ts";

const projectId = "prj_01J0000000000000000000000A";
const items = (count: number) =>
  Array.from({ length: count }, (_, n) => ({ kind: "issue", number: n + 1 }));
const refresh = (list: unknown) =>
  v.safeParse(refreshForgeItemsSchema, { projectId, items: list, force: false }).success;
const resolve = (number: number) =>
  v.safeParse(resolveForgeItemArgSchema, { projectId, kind: "issue", number }).success;

describe("refreshForgeItemsSchema", () => {
  test("Too many items", () => {
    expect([refresh(items(0)), refresh(items(101))]).toEqual([false, false]);
    expect([refresh(items(1)), refresh(items(100))]).toEqual([true, true]);
  });
  test("an item number has at most 9 digits", () => {
    expect(refresh([{ kind: "issue", number: 999_999_999 }])).toBe(true);
    expect(refresh([{ kind: "issue", number: 1_000_000_000 }])).toBe(false);
  });
});

describe("resolveForgeItemArgSchema", () => {
  test("an item number has at most 9 digits", () => {
    expect(resolve(999_999_999)).toBe(true);
    expect(resolve(1_000_000_000)).toBe(false);
  });
});
