import { describe, expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import { createToolRegistry } from "../../src/services/registry.ts";
import { createMainAgentTools } from "../../src/tools/main-agent.ts";
import { createInMemoryMainAgentPorts } from "../testing/change-ports.ts";
import { CALLER, running, setup } from "./main-agent-setup.ts";

const planning = () =>
  setup(running({ phase: { id: "plan", kind: "plan", iteration: 1, gate: "escalating" } }));

const back = { phase: "define", reason: "the spec misses a case" };

describe("Phase move tools", () => {
  test("Move forward", async () => {
    const s = planning();
    expect(await s.call("next_phase", {})).toEqual({
      outcome: "ok",
      data: { result: "moved", phase: "build", kind: "build", iteration: 1 },
    });
    expect(s.ports.calls.moves).toEqual([{ by: CALLER }]);
  });

  test("Every failing condition is returned", async () => {
    const s = planning();
    const issues = [
      { source: "gate", code: "gate-not-approved", message: "not approved", subject: "plan" },
      { source: "dependency", code: "dependency-not-merged", message: "not merged" },
    ];
    s.ports.refuseNext(
      "next",
      domainError("phase-incomplete", "the phase is incomplete", { issues }),
    );
    expect(await s.call("next_phase", {})).toEqual({
      outcome: "failed",
      code: "phase-incomplete",
      message: "the phase is incomplete",
      details: { issues },
    });
  });

  test("Return with a reason", async () => {
    const s = planning();
    expect(await s.call("return_to_phase", back)).toEqual({
      outcome: "ok",
      data: { result: "moved", phase: "define", kind: "specify", iteration: 2 },
    });
    await s.call("return_to_phase", { ...back, stuckRequestId: "rq-1" });
    expect(s.ports.calls.moves.map((m) => m.back)).toEqual([
      back,
      { ...back, stuckRequestId: "rq-1" },
    ]);
  });

  test("Return held by the cap", async () => {
    const s = planning();
    s.ports.answerNextReturn({ result: "stuck-raised", requestId: "rq-9" });
    expect(await s.call("return_to_phase", back)).toEqual({
      outcome: "ok",
      data: { result: "stuck-raised", requestId: "rq-9" },
    });
  });

  test("a refused return names its issues in the message", async () => {
    const s = planning();
    const issues = [{ path: "reason", message: "must not be empty" }];
    s.ports.refuseNext("back", domainError("invalid-change", "the reason is empty", { issues }));
    expect(await s.call("return_to_phase", back)).toEqual({
      outcome: "failed",
      code: "invalid-change",
      message: "the reason is empty: reason: must not be empty",
    });
  });

  test("arguments outside their shape are invalid", async () => {
    const s = planning();
    for (const [name, args] of [
      ["next_phase", { phase: "build" }],
      ["return_to_phase", { ...back, reason: "" }],
      ["return_to_phase", { ...back, reason: "x".repeat(2001) }],
      ["return_to_phase", { ...back, stuckRequestId: "a b" }],
      ["return_to_phase", { reason: "r" }],
    ] as const) {
      expect((await s.call(name, args)).outcome).toBe("invalid");
    }
    expect(s.writes()).toBe(0);
  });

  test("no parameter is refused by the registry rules", () => {
    const registry = createToolRegistry();
    const tools = createMainAgentTools(createInMemoryMainAgentPorts()).filter((t) =>
      ["write_plan", "next_phase", "return_to_phase"].includes(t.name),
    );
    expect(tools).toHaveLength(3);
    for (const tool of tools) expect(() => registry.register(tool)).not.toThrow();
  });
});
