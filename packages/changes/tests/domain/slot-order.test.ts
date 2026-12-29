import { describe, expect, test } from "bun:test";
import { idOf, type Priority } from "@livespec/contracts";
import type { Change } from "../../src/domain/change.ts";
import { slotOrder } from "../../src/domain/slot-order.ts";

const started = (id: string, priority: Priority, hour: number, paused = false): Change => ({
  id: idOf("change", id),
  projectId: idOf("project", "p"),
  name: id.toLowerCase(),
  createdAt: new Date(0),
  priority,
  dependsOn: [],
  context: { summary: "s", references: [], notes: [] },
  version: 1,
  state: {
    stage: "started",
    pin: { packId: "k", versionId: "v", number: 1 },
    phase: { phaseId: "specify", kind: "specify", iteration: 1 },
    paused,
    mainSessionOpened: false,
    startedAt: new Date(Date.UTC(2026, 0, 1, hour)),
    changeIterations: 3,
    leftPlan: false,
    phaseIterations: {},
  },
});

describe("slotOrder", () => {
  test("orders by priority, start time, id; paused excluded", () => {
    const order = slotOrder([
      started("A", "normal", 10),
      started("B", "urgent", 11),
      started("C", "normal", 9),
      started("D", "urgent", 8, true),
    ]);
    expect(order).toEqual([idOf("change", "B"), idOf("change", "C"), idOf("change", "A")]);
  });
  test("ties on priority and time fall back to id; unstarted and closed are excluded", () => {
    const notStarted: Change = { ...started("N", "urgent", 1), state: { stage: "not-started" } };
    const closed: Change = {
      ...started("X", "urgent", 1),
      state: { stage: "closed", outcome: { kind: "abandoned" }, closedAt: new Date(0) },
    };
    const order = slotOrder([started("b", "low", 5), started("a", "low", 5), notStarted, closed]);
    expect(order).toEqual([idOf("change", "a"), idOf("change", "b")]);
  });
});
