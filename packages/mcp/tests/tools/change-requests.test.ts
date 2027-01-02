import { describe, expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import { CALLER, running, setup, VALID_ARGS } from "./main-agent-setup.ts";

const gate = {
  ask: "Approve the spec?",
  whyNow: "it is written",
  ifLater: "I wait",
  claims: [{ text: "One requirement", evidence: ["ref:requirement/r1@1"] }],
  evidence: ["ref:requirement/r2@3"],
};

const requirementRef = (id: string, version: number) => ({
  kind: "requirement" as const,
  id,
  version,
});

describe("Gate request tool", () => {
  test("Gate cites the drafts", async () => {
    const s = setup();
    const { claims: _claims, evidence: _evidence, ...bare } = gate;
    expect((await s.call("request_gate", bare)).outcome).toBe("ok");
    expect((await s.call("request_gate", { ...bare, claims: [{ text: "c" }] })).outcome).toBe("ok");
    expect(s.ports.calls.gates.map((call) => call.gate)).toEqual([
      { ...bare, claims: [], evidence: [] },
      { ...bare, claims: [{ text: "c", evidence: [] }], evidence: [] },
    ]);
  });

  test("the port receives parsed references", async () => {
    const s = setup();
    expect(await s.call("request_gate", gate)).toEqual({
      outcome: "ok",
      data: { requestId: "rq-gate", round: 1 },
    });
    expect(s.ports.calls.gates).toEqual([
      {
        by: CALLER,
        gate: {
          ...gate,
          claims: [{ text: "One requirement", evidence: [requirementRef("r1", 1)] }],
          evidence: [requirementRef("r2", 3)],
        },
      },
    ]);
  });

  test("a reference text that does not parse names its path", async () => {
    const s = setup();
    const claims = [{ text: "c", evidence: ["ref:requirement/r1@1", "chg:c1"] }];
    for (const [args, path] of [
      [{ ...gate, claims }, "claims.0.evidence.1"],
      [{ ...gate, evidence: ["chg:c1"] }, "evidence.0"],
    ] as const) {
      expect(await s.call("request_gate", args)).toEqual({
        outcome: "failed",
        code: "invalid-reference",
        message: `${path}: invalid reference chg:c1; expected ref:<kind>/<id>@<version>`,
      });
    }
    expect(s.ports.calls.gates).toEqual([]);
  });

  test("arguments over their limits are invalid", async () => {
    const s = setup();
    for (const over of [
      { ask: "" },
      { ask: "x".repeat(301) },
      { ask: "a\nb" },
      { claims: Array.from({ length: 21 }, () => ({ text: "c", evidence: [] })) },
      { claims: [{ text: "c", evidence: Array(21).fill("ref:requirement/r1@1") }] },
      { evidence: Array(21).fill("ref:requirement/r1@1") },
    ]) {
      expect((await s.call("request_gate", { ...gate, ...over })).outcome).toBe("invalid");
    }
    expect(s.ports.calls.gates).toEqual([]);
  });

  test("Plan is not ready", async () => {
    const s = setup(
      running({ phase: { id: "plan", kind: "plan", iteration: 1, gate: "escalating" } }),
    );
    const details = {
      issues: [{ source: "units", code: "base-run-pending", message: "still running" }],
      messageFollows: true,
    };
    s.ports.refuseNext("gate", domainError("plan-not-ready", "not ready", details));
    expect(await s.call("request_gate", VALID_ARGS.request_gate)).toEqual({
      outcome: "failed",
      code: "plan-not-ready",
      message: "not ready",
      details,
    });
  });

  test("a refusal of the port names its reasons", async () => {
    const s = setup();
    const issues = [{ path: "requirement:d-2", message: "needs a scenario" }];
    s.ports.refuseNext("gate", domainError("invalid-docs", "the spec is invalid", { issues }));
    expect(await s.call("request_gate", gate)).toEqual({
      outcome: "failed",
      code: "invalid-docs",
      message: "the spec is invalid: requirement:d-2: needs a scenario",
    });
  });

  test("a refusal for open findings names their ids and titles", async () => {
    const s = setup();
    const findings = [
      { id: "f-1", title: "Cap is not testable", severity: "major", open: true },
      { id: "f-2", title: "Window is missing", severity: "minor", open: true },
    ];
    s.ports.refuseNext(
      "gate",
      domainError("open-findings", "the review has open findings", { findings }),
    );
    expect(await s.call("request_gate", gate)).toEqual({
      outcome: "failed",
      code: "open-findings",
      message: "the review has open findings: f-1: Cap is not testable; f-2: Window is missing",
    });
  });
});

describe("Change question tool", () => {
  test("Question about the change", async () => {
    const s = setup(
      running({ phase: { id: "define", kind: "specify", iteration: 1, gate: "self" } }),
    );
    expect(await s.call("ask_question", VALID_ARGS.ask_question)).toEqual({
      outcome: "ok",
      data: { requestId: "rq-q1" },
    });
    expect(s.ports.calls.questions).toEqual([
      {
        by: CALLER,
        question: {
          ask: "Which limit?",
          whyNow: "the spec depends on it",
          options: [
            { id: "a", label: "Per address", consequence: "simple", recommended: false },
            { id: "b", label: "Per account", consequence: "fair", recommended: false },
          ],
          evidence: [requirementRef("r1", 1)],
          onLater: "I keep writing",
        },
      },
    ]);
  });

  test("has the refusals of the Shaping question", async () => {
    const s = setup();
    const args = VALID_ARGS.ask_question;
    expect((await s.call("ask_question", { ...args, evidence: [] })).outcome).toBe("invalid");
    expect(await s.call("ask_question", { ...args, evidence: ["chg:c1"] })).toEqual({
      outcome: "failed",
      code: "invalid-reference",
      message: "evidence.0: invalid reference chg:c1; expected ref:<kind>/<id>@<version>",
    });
    expect(s.ports.calls.questions).toEqual([]);
  });
});

describe("Evidence arguments", () => {
  test("the descriptions say what a reference looks like", () => {
    const tools = (["main", "shaping"] as const)
      .flatMap((role) => setup().registry.list(role))
      .filter((t) => ["request_gate", "ask_question"].includes(t.name));
    expect(tools).toHaveLength(3);
    for (const tool of tools) {
      expect(tool.description).toContain("ref:change/<id>@<version>");
      expect(tool.description).toContain("call search_project with the title");
    }
  });
});
