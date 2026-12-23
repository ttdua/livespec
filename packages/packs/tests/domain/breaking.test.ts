import { describe, expect, test } from "bun:test";
import { breakingSkills } from "../../src/domain/breaking.ts";
import type { PackManifest } from "../../src/domain/manifest.ts";

const manifest: PackManifest = {
  name: "p",
  loops: {},
  limits: {},
  phases: [
    {
      id: "a",
      kind: "build",
      gate: "self",
      checks: [],
      skills: { main: { required: ["r"], optional: ["o"] } },
      subagents: [{ role: "main", mode: "auto", skills: ["s"] }],
      fragments: {},
    },
  ],
};
const skill = (name: string) => ({ name, description: "d", files: [] });

describe("breakingSkills", () => {
  test("a referenced skill that is missing is named", () => {
    expect(breakingSkills(manifest, [skill("o"), skill("s"), skill("z")])).toEqual(["r"]);
  });
  test("an unreferenced missing skill is allowed", () => {
    expect(breakingSkills(manifest, [skill("r"), skill("o"), skill("s")])).toEqual([]);
  });
  test("all missing names are returned", () => {
    expect(breakingSkills(manifest, [])).toEqual(["r", "o", "s"]);
  });
});
