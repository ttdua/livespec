import { describe, expect, test } from "bun:test";
import { bunSkillCodec } from "@livespec/skills/server";
import { file, skillMd } from "@livespec/skills/testing";
import { loadManifest } from "../../src/domain/load-manifest.ts";

const yaml = (skills: string, sub = "") => `name: p
phases:
  - id: build
    kind: build
    gate: self
    checks: []
    skills:
      main:
        required: [${skills}]
        optional: []
    subagents: [${sub}]
    fragments: {}
loops: {}
limits: {}
`;
const snap = (manifest: string | undefined, ...names: string[]) => ({
  revision: null,
  files: [
    ...(manifest === undefined ? [] : [file("manifest.yaml", manifest)]),
    ...names.map((n) => file(`skills/${n}/SKILL.md`, skillMd(n))),
  ],
});

describe("loadManifest", () => {
  test("loads manifest and skills", () => {
    const r = loadManifest(snap(yaml("a"), "a", "b"), bunSkillCodec);
    expect(r.ok && r.value.skills.map((s) => s.name)).toEqual(["a", "b"]);
  });

  test("unparsable YAML is refused at the root", () => {
    const r = loadManifest(snap("a: [unclosed", "a"), bunSkillCodec);
    expect(!r.ok && r.error.code).toBe("invalid-manifest");
    expect(!r.ok && r.error.details.issues.map((i) => i.path)).toEqual([""]);
  });

  test("missing manifest file is an issue at the root", () => {
    const r = loadManifest(snap(undefined, "a"), bunSkillCodec);
    expect(!r.ok && r.error.details.issues.map((i) => i.path)).toEqual([""]);
  });

  test("missing skill is refused at the reference", () => {
    const r = loadManifest(snap(yaml("x"), "a"), bunSkillCodec);
    const issues = !r.ok ? r.error.details.issues : [];
    expect(issues.map((i) => i.path)).toEqual(["phases.0.skills.main.required.0"]);
    expect(issues[0]?.message).toContain("x");
  });

  test("subagent skill references are checked", () => {
    const sub = "{ role: main, mode: auto, skills: [y] }";
    const r = loadManifest(snap(yaml("a", sub), "a"), bunSkillCodec);
    expect(!r.ok && r.error.details.issues[0]?.path).toBe("phases.0.subagents.0.skills.0");
  });

  test("a skill failure becomes issues", () => {
    const s = {
      revision: null,
      files: [file("manifest.yaml", yaml("")), file("a/SKILL.md", "bad")],
    };
    const r = loadManifest(s, bunSkillCodec);
    expect(!r.ok && r.error.details.issues.map((i) => i.path)).toEqual(["a/SKILL.md"]);
  });
});
