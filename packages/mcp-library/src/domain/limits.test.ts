import { describe, expect, test } from "bun:test";
import { admits, validateLimits } from "./limits.ts";

describe("validateLimits", () => {
  test("empty roles and unknown roles are refused", () => {
    for (const input of [{ roles: [] }, { roles: ["designer"] }] as never[]) {
      const r = validateLimits(input);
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
