import { describe, expect, test } from "bun:test";
import { validateDenial } from "../../src/domain/denials.ts";

describe("validateDenial", () => {
  test("refuses malformed denials", () => {
    const bad = [
      { role: null, kind: "tool", name: "mcp__github__*" },
      { role: null, kind: "tool", name: "a,b" },
      { role: null, kind: "tool", name: "+x" },
      { role: null, kind: "tool", name: "-x" },
      { role: null, kind: "tool", name: "" },
      { role: "designer", kind: "tool", name: "x" },
    ];
    for (const d of bad) {
      const r = validateDenial(d);
      expect(!r.ok && r.error.code).toBe("invalid-setting");
    }
  });
  test("accepts a tool denial", () => {
    const d = { role: null, kind: "tool", name: "mcp__github__create_issue" } as const;
    expect(validateDenial(d)).toEqual({ ok: true, value: d });
  });
});
