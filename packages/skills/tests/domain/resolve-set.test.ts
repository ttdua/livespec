import { describe, expect, test } from "bun:test";
import { resolveSkillSet } from "../../src/domain/resolve-set.ts";
import type { ProjectSkillSetting, SetCandidate } from "../../src/domain/values.ts";

const pack = (name: string): SetCandidate => ({
  name,
  kind: "workflow",
  version: null,
  contentHash: `p-${name}`,
});
const shared = (name: string): SetCandidate => ({
  name,
  kind: "shared",
  version: 1,
  contentHash: `s-${name}`,
});
const setting = (name: string, o: Partial<ProjectSkillSetting> = {}): ProjectSkillSetting => ({
  name,
  enabled: true,
  roles: null,
  phaseKinds: null,
  ...o,
});
const names = (r: ReturnType<typeof resolveSkillSet>) => r.skills.map((s) => s.name);

describe("resolveSkillSet", () => {
  test("Pack skills come first, shared sorted by name", () => {
    const r = resolveSkillSet({
      pack: [pack("spec-driven-development")],
      shared: [shared("b"), shared("a")],
      settings: [],
      role: "main",
    });
    expect(names(r)).toEqual(["spec-driven-development", "a", "b"]);
  });

  test("Disabled skill is left out", () => {
    const r = resolveSkillSet({
      pack: [],
      shared: [shared("a"), shared("b")],
      settings: [setting("a", { enabled: false })],
      role: "main",
    });
    expect(names(r)).toEqual(["b"]);
    expect(r.shadowed).toEqual([]);
  });

  test("Role limit", () => {
    const q = {
      pack: [],
      shared: [shared("ui-style")],
      settings: [setting("ui-style", { roles: ["implementer" as const] })],
    };
    expect(names(resolveSkillSet({ ...q, role: "implementer" }))).toEqual(["ui-style"]);
    expect(names(resolveSkillSet({ ...q, role: "reviewer" }))).toEqual([]);
  });

  test("Phase limit", () => {
    const q = {
      pack: [],
      shared: [shared("a")],
      settings: [setting("a", { phaseKinds: ["build" as const] })],
      role: "main" as const,
    };
    expect(names(resolveSkillSet({ ...q, phaseKind: "build" }))).toEqual(["a"]);
    expect(names(resolveSkillSet({ ...q, phaseKind: "review" }))).toEqual([]);
    expect(names(resolveSkillSet(q))).toEqual([]);
  });

  test("Pack skill shadows a shared skill", () => {
    const r = resolveSkillSet({
      pack: [pack("tdd")],
      shared: [shared("tdd"), shared("a")],
      settings: [],
      role: "main",
    });
    expect(r.skills.map((s) => [s.name, s.kind])).toEqual([
      ["tdd", "workflow"],
      ["a", "shared"],
    ]);
    expect(r.shadowed.map((s) => s.name)).toEqual(["tdd"]);
    expect(r.shadowed[0]?.kind).toBe("shared");
  });
});
