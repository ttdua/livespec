import { describe, expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import { CALLER, running, setup } from "./main-agent-setup.ts";

const planning = () =>
  setup(running({ phase: { id: "plan", kind: "plan", iteration: 1, gate: "escalating" } }));

const unit = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  covers: ["r1"],
  scenarios: [{ requirement: "r1", name: "Over cap" }],
  files: ["src/form.ts"],
  depends: [],
  verify: "bun test",
  difficulty: "low",
  ...over,
});

describe("Plan tool", () => {
  test("Plan written", async () => {
    const s = planning();
    const gaps = [{ requirement: "Per-IP cap", scenario: "Under cap" }];
    s.ports.answerNextPlan({ gaps });

    const units = [unit("form", { buildMode: "subagent", tags: ["backend"] }), unit("api")];
    const result = await s.call("write_plan", { units });

    expect(result).toMatchObject({
      outcome: "ok",
      data: {
        units: [
          { name: "form", proposedBy: "main-agent" },
          { name: "api", proposedBy: "rules" },
        ],
        gaps,
        messageFollows: true,
      },
    });
    expect(s.ports.calls.plans).toEqual([{ by: CALLER, units: JSON.parse(JSON.stringify(units)) }]);
  });

  test("Invalid plan names every issue", async () => {
    const s = planning();
    const issues = [
      { path: "0.verify", message: "verify must be one non-empty line" },
      { path: "1.depends.0", message: 'unknown dependency "gone"' },
    ];
    s.ports.refuseNext("plan", domainError("invalid-plan", "the plan is invalid", { issues }));

    const units = [unit("form", { verify: "a\nb" }), unit("api", { depends: ["gone"] })];
    expect(await s.call("write_plan", { units })).toEqual({
      outcome: "failed",
      code: "invalid-plan",
      message: "the plan is invalid",
      details: { issues },
    });
    expect(s.ports.calls.plans).toEqual([]);
  });

  test("Requirement found by search", async () => {
    const s = planning();

    await s.call("write_plan", { units: [unit("form", { covers: ["d-1"] })] });

    expect(s.ports.calls.plans[0]?.units[0]?.covers).toEqual(["d-1"]);
  });

  test("long scenario names, files and verify commands reach the service", async () => {
    const s = planning();
    const long = "x".repeat(3000);

    const result = await s.call("write_plan", {
      units: [
        unit("form", {
          scenarios: [{ requirement: "r1", name: long }],
          files: [`src/${long}.ts`],
          verify: `bun test ${long}`,
        }),
      ],
    });

    expect(result.outcome).toBe("ok");
    expect(s.ports.calls.plans[0]?.units[0]).toMatchObject({
      scenarios: [{ name: long }],
      files: [`src/${long}.ts`],
      verify: `bun test ${long}`,
    });
  });

  test("a scenario name, file or verify command over 50 000 characters is invalid", async () => {
    const s = planning();
    const over = "x".repeat(50_001);
    const cases = [
      {
        path: "units.0.scenarios.0.name",
        units: [unit("form", { scenarios: [{ requirement: "r1", name: over }] })],
      },
      { path: "units.0.files.0", units: [unit("form", { files: [over] })] },
      { path: "units.0.verify", units: [unit("form", { verify: over })] },
    ];
    for (const { path, units } of cases) {
      const r = await s.call("write_plan", { units });
      expect(r.outcome).toBe("invalid");
      if (r.outcome === "invalid") expect(r.issues.map((i) => i.path)).toContain(path);
    }
    expect(s.ports.calls.plans).toEqual([]);
  });

  test("an empty scenario name reaches the service", async () => {
    const s = planning();

    const result = await s.call("write_plan", {
      units: [unit("form", { scenarios: [{ requirement: "r1", name: "" }] })],
    });

    expect(result.outcome).toBe("ok");
    expect(s.ports.calls.plans[0]?.units[0]?.scenarios).toEqual([{ requirement: "r1", name: "" }]);
  });

  test("arguments outside their shape are invalid", async () => {
    const s = planning();
    const many = Array.from({ length: 31 }, (_, i) => unit(`u${i}`));
    for (const units of [
      [],
      many,
      [unit("form", { difficulty: "huge" })],
      [unit("form", { buildMode: "later" })],
      [unit("form", { tags: ["unheard-of"] })],
      [unit("form", { extra: 1 })],
    ]) {
      expect((await s.call("write_plan", { units })).outcome).toBe("invalid");
    }
    expect(s.writes()).toBe(0);
  });
});
