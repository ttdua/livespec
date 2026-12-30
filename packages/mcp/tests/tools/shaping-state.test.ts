import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { SessionBinding } from "../../src/domain/binding.ts";
import { createInMemoryShapingAgentPorts } from "../testing/shaping-ports.ts";
import type { ShapingAgentTool } from "../../src/domain/shaping-tools.ts";
import { checkShapingState } from "../../src/tools/shaping-state.ts";

const SH = idOf("shaping", "sh1");
const shapingBinding: SessionBinding = {
  sessionId: idOf("session", "s1"),
  projectId: idOf("project", "p1"),
  subject: { kind: "shaping", id: SH },
  role: "shaping",
  taskId: "shaping:sh1",
};
const strict = "record_findings";

async function refusal(
  view: Parameters<ReturnType<typeof createInMemoryShapingAgentPorts>["setState"]>[1] | undefined,
  tool: ShapingAgentTool = strict,
  binding = shapingBinding,
) {
  const ports = createInMemoryShapingAgentPorts();
  if (view !== undefined) ports.setState(SH, view);
  const r = await checkShapingState(ports.states, binding, tool);
  return r.ok ? undefined : r.error.message;
}

describe("checkShapingState", () => {
  test("a change binding is not bound to a Shaping", async () => {
    const binding: SessionBinding = {
      ...shapingBinding,
      subject: { kind: "change", id: idOf("change", "c1") },
    };
    expect(await refusal({ stage: "active", inReview: false }, strict, binding)).toBe(
      "this session is not bound to a Shaping",
    );
  });

  test("an unknown Shaping is not found", async () => {
    expect(await refusal(undefined)).toBe("the shaping was not found");
  });

  test("a queued Shaping is refused", async () => {
    expect(await refusal({ stage: "queued", inReview: false })).toBe("the shaping is queued");
  });

  test("approved and declined Shapings are closed", async () => {
    for (const stage of ["approved", "declined"] as const) {
      expect(await refusal({ stage, inReview: false })).toBe("the shaping is closed");
    }
  });

  test("review refuses the tools the review does not allow", async () => {
    const view = { stage: "active", inReview: true } as const;
    expect(await refusal(view)).toBe("the brief is in review");
    expect(await refusal(view, "report_progress")).toBeUndefined();
  });

  test("an active Shaping passes with its id", async () => {
    const ports = createInMemoryShapingAgentPorts();
    ports.setState(SH, { stage: "active", inReview: false });
    expect(await checkShapingState(ports.states, shapingBinding, strict)).toEqual({
      ok: true,
      value: SH,
    });
  });
});
