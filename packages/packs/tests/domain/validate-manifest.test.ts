import { describe, expect, test } from "bun:test";
import { validateManifest } from "../../src/domain/validate-manifest.ts";

const phase = (over: Record<string, unknown> = {}) => ({
  id: "define",
  kind: "specify",
  gate: "human",
  checks: [],
  skills: {},
  subagents: [],
  fragments: {},
  ...over,
});
const manifest = (over: Record<string, unknown> = {}) => ({
  name: "p",
  phases: [phase()],
  loops: { a: 1 },
  limits: { b: 0 },
  ...over,
});
const paths = (input: unknown): string[] => {
  const r = validateManifest(input);
  return r.ok ? [] : r.error.details.issues.map((i) => i.path);
};

describe("validateManifest", () => {
  test("valid manifest is accepted", () => {
    const input = manifest({
      phases: [
        phase({ checks: ["spec-format"], skills: { main: { required: ["x"], optional: [] } } }),
        phase({ id: "plan", kind: "plan", gate: "escalating", checks: ["coverage"] }),
        phase({ id: "build", kind: "build", gate: "self" }),
        phase({
          id: "review",
          kind: "review",
          gate: "self",
          subagents: [{ role: "main", mode: "auto", when: ["a"], skills: ["x"], advisory: true }],
          fragments: { k: "v" },
        }),
        phase({ id: "ship", kind: "ship" }),
      ],
    });
    const r = validateManifest(input);
    expect(r.ok && r.value.phases.map((p) => p.kind)).toEqual([
      "specify",
      "plan",
      "build",
      "review",
      "ship",
    ]);
  });

  test("every invalid field is reported", () => {
    const input = manifest({
      phases: [phase(), phase({ id: "b", kind: "deploy", gate: "maybe" })],
    });
    expect(paths(input)).toEqual(["phases.1.kind", "phases.1.gate"]);
  });

  test("unknown field is refused", () => {
    expect(paths(manifest({ colour: "red" }))).toEqual(["colour"]);
    expect(paths(manifest({ phases: [phase({ colour: 1 })] }))).toEqual(["phases.0.colour"]);
  });

  test("duplicate phase id is refused at the second id", () => {
    expect(paths(manifest({ phases: [phase(), phase()] }))).toEqual(["phases.1.id"]);
  });

  test("wrong role key is refused", () => {
    const input = manifest({
      phases: [phase({ skills: { wizard: { required: [], optional: [] } } })],
    });
    expect(paths(input)).toEqual(["phases.0.skills.wizard"]);
  });

  test("negative limit is refused", () => {
    expect(paths(manifest({ loops: { a: -1 } }))).toEqual(["loops.a"]);
    expect(paths(manifest({ limits: { b: 1.5 } }))).toEqual(["limits.b"]);
  });

  test("unknown check is refused", () => {
    const input = manifest({ phases: [phase({ checks: ["lint-clean"] })] });
    const r = validateManifest(input);
    const issues = !r.ok ? r.error.details.issues : [];
    expect(issues.map((i) => i.path)).toEqual(["phases.0.checks.0"]);
    expect(issues[0]?.message).toContain("lint-clean");
  });

  test("check in a disallowed phase kind is refused", () => {
    const input = manifest({ phases: [phase({ kind: "build", checks: ["spec-format"] })] });
    const r = validateManifest(input);
    expect(!r.ok && r.error.details.issues[0]?.path).toBe("phases.0.checks.0");
    const msg = !r.ok ? (r.error.details.issues[0]?.message ?? "") : "";
    expect(msg).toContain("spec-format");
    expect(msg).toContain("specify");
  });

  test("shape problems are reported with paths", () => {
    expect(paths("nope")).toEqual([""]);
    expect(paths(manifest({ name: "", phases: [] }))).toEqual(["name", "phases"]);
    expect(
      paths(
        manifest({
          phases: [
            phase({
              subagents: [{ role: "x", mode: "never", extra: 1 }],
              fragments: { k: 1 },
              skills: { main: { required: [""], optional: "no", more: 1 } },
            }),
          ],
        }),
      ).toSorted(),
    ).toEqual(
      [
        "phases.0.fragments.k",
        "phases.0.skills.main.more",
        "phases.0.skills.main.optional",
        "phases.0.skills.main.required.0",
        "phases.0.subagents.0.extra",
        "phases.0.subagents.0.mode",
        "phases.0.subagents.0.role",
      ].toSorted(),
    );
  });
});
