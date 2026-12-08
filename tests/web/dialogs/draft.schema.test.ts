import { describe, expect, test } from "bun:test";
import { isSaveDraft } from "../../../apps/web/src/lib/features/dialogs/schemas/draft.schema.ts";

const ok = isSaveDraft;

describe("draft input validation", () => {
  test("valid key and JSON value pass", () => {
    expect(ok({ key: "fixture:a", value: "str" })).toBe(true);
    expect(ok({ key: "fixture:src/a.ts:12", value: { n: [1, null] } })).toBe(true);
  });
  test("malformed keys fail", () => {
    for (const key of ["Fixture:a", "fixture", "fixture:"])
      expect(ok({ key, value: 1 })).toBe(false);
  });
  test("keys longer than 256 characters fail", () => {
    const key = (n: number) => `fixture:${"k".repeat(n - "fixture:".length)}`;
    expect(ok({ key: key(256), value: 1 })).toBe(true);
    expect(ok({ key: key(257), value: 1 })).toBe(false);
  });
  test("oversized value fails", () => {
    expect(ok({ key: "fixture:a", value: "é".repeat(32769) })).toBe(false);
    expect(ok({ key: "fixture:a", value: "é".repeat(32000) })).toBe(true);
  });
  test("non-JSON values fail", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    for (const value of [undefined, () => 1, Number.NaN, 1n, new Date(0), cyclic])
      expect(ok({ key: "fixture:a", value })).toBe(false);
  });
});
