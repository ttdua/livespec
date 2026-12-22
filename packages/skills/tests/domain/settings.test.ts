import { describe, expect, test } from "bun:test";
import { validateSetting } from "../../src/domain/settings.ts";

const known = new Set(["a"]);
const code = (r: ReturnType<typeof validateSetting>) => (r.ok ? null : r.error.code);

describe("validateSetting", () => {
  test("an unknown role is invalid", () => {
    expect(code(validateSetting("a", { enabled: true, roles: ["designer"] }, known))).toBe(
      "invalid-setting",
    );
  });
  test("an unknown phase kind is invalid", () => {
    expect(code(validateSetting("a", { enabled: true, phaseKinds: ["nap"] }, known))).toBe(
      "invalid-setting",
    );
  });
  test("an empty limit list is invalid", () => {
    expect(code(validateSetting("a", { enabled: true, roles: [] }, known))).toBe("invalid-setting");
    expect(code(validateSetting("a", { enabled: true, phaseKinds: [] }, known))).toBe(
      "invalid-setting",
    );
  });
  test("an unknown skill name is invalid", () => {
    expect(code(validateSetting("zzz", { enabled: true }, known))).toBe("invalid-setting");
  });
  test("enabled without limits is the default", () => {
    const r = validateSetting("a", { enabled: true }, known);
    expect(r.ok && r.value).toBe("default");
    const n = validateSetting("a", { enabled: true, roles: null, phaseKinds: null }, known);
    expect(n.ok && n.value).toBe("default");
  });
  test("a disabled or limited skill returns a setting", () => {
    const off = validateSetting("a", { enabled: false }, known);
    expect(off.ok && off.value).toEqual({
      name: "a",
      enabled: false,
      roles: null,
      phaseKinds: null,
    });
    const lim = validateSetting(
      "a",
      { enabled: true, roles: ["implementer"], phaseKinds: ["build"] },
      known,
    );
    expect(lim.ok && lim.value).toEqual({
      name: "a",
      enabled: true,
      roles: ["implementer"],
      phaseKinds: ["build"],
    });
  });
});
