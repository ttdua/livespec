import { describe, expect, test } from "bun:test";
import { admits, validateLimits } from "../../src/domain/limits.ts";

describe("validateLimits", () => {
  test("empty roles and unknown roles are refused", () => {
    // @ts-expect-error deliberately not a session role
    const unknownRole = validateLimits({ roles: ["designer"] });
    for (const r of [validateLimits({ roles: [] }), unknownRole]) {
      expect(!r.ok && r.error.code).toBe("invalid-setting");
    }
  });
  test("empty input yields no limits", () => {
    expect(validateLimits({})).toEqual({ ok: true, value: { roles: null, phaseKinds: null } });
  });
});

describe("admits", () => {
  const l = { roles: ["implementer"], phaseKinds: ["build"] } as const;
  test("limited", () => {
    expect(admits(l, "implementer", "build")).toBe(true);
    expect(admits(l, "implementer", "review")).toBe(false);
    expect(admits(l, "implementer")).toBe(false);
    expect(admits(l, "reviewer", "build")).toBe(false);
  });
  test("null limits admit all", () => {
    expect(admits({ roles: null, phaseKinds: null }, "main")).toBe(true);
  });
});
