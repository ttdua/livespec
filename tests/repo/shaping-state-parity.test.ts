import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { checkShapingState, type SessionBinding, type ShapingStateView } from "@livespec/mcp";
import { checkRecording, type Shaping, type ShapingStage } from "@livespec/shapings";

const ID = idOf("shaping", "sh1");
const at = new Date(0);
const binding: SessionBinding = {
  sessionId: idOf("session", "s1"),
  projectId: idOf("project", "p1"),
  subject: { kind: "shaping", id: ID },
  role: "shaping",
  taskId: "shaping:sh1",
};

const STAGES: Record<string, ShapingStage> = {
  queued: { stage: "queued" },
  active: { stage: "active", activatedAt: at },
  "active in review": {
    stage: "active",
    activatedAt: at,
    review: { requestId: idOf("request", "rq1") },
  },
  approved: {
    stage: "approved",
    activatedAt: at,
    closedAt: at,
    outcome: { created: [], amended: [], noChangeReason: "dup" },
  },
  declined: { stage: "declined", closedAt: at, reason: "no" },
};

const shapingIn = (state: ShapingStage): Shaping => ({
  id: ID,
  projectId: binding.projectId,
  title: "Rate limit",
  openedAt: at,
  updatedAt: at,
  pin: { packId: "pk", versionId: "v1", number: 1 },
  round: 1,
  state,
  version: 1,
});

/** The view the composition root derives from a Shaping. */
const viewOf = ({ state }: Shaping): ShapingStateView => ({
  stage: state.stage,
  inReview: state.stage === "active" && state.review !== undefined,
});

describe("Shaping state check parity", () => {
  for (const [name, state] of Object.entries(STAGES)) {
    test(`${name}: the tool check agrees with checkRecording`, async () => {
      const shaping = shapingIn(state);
      const states = { read: async () => viewOf(shaping) };
      const tool = await checkShapingState(states, binding, { allowInReview: false });
      const domain = checkRecording(shaping);
      expect(tool.ok).toBe(domain.ok);
      if (!tool.ok && !domain.ok) expect(tool.error.message).toBe(domain.error.message);
    });
  }
});
