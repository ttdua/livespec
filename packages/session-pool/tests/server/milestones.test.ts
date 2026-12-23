import { afterEach, describe, expect, test } from "bun:test";
import type { EffortDecisionRequest } from "@livespec/contracts";
import { decodeDeciderContext } from "@livespec/decider-system-one";
import { createBed, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  enqueueOk,
  mainRequest,
  openIdle,
  scoutRequest,
  stateOf,
  until,
  USAGE,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const answer = (effort: string) =>
  bed.decider.answerNext("effort", { effort, reason: "milestone" });

async function mainOn(models: Parameters<typeof createBed>[0]) {
  bed = await createBed({ tier: "deep", ...models });
  bed.decider.answerNext("session", {
    model: { agentId: "agent-a", modelId: "model-a" },
    effort: "medium",
    reason: "fits",
  });
  return openIdle(bed, mainRequest());
}

const effortSignals = () =>
  (bed.decider.requests as readonly { context: string }[])
    .slice(1)
    .map((r) => decodeDeciderContext(r.context).riskSignals);

const effortRequests = () => bed.decider.requests.length - 1;

describe("milestones risk signals", () => {
  test("Re-decision sees the plan written after Start", async () => {
    let files: readonly string[] = [];
    const id = await mainOn({ riskFiles: async () => files });
    files = ["db/migrations/002_add.ts"];
    answer("high");
    await enqueueOk(bed, id, "instruction", "phase two", { kind: "phase", id: "m-1" });
    await until(() => effortRequests() === 1);
    expect(effortSignals()).toEqual([["migration"]]);
  });

  test("Failed unit read on a re-decision", async () => {
    const id = await mainOn({
      riskFiles: async () => {
        throw new Error("db down");
      },
    });
    answer("high");
    await enqueueOk(bed, id, "instruction", "phase two", { kind: "phase", id: "m-1" });
    await until(() => effortRequests() === 1);
    expect(effortSignals()).toEqual([[]]);
    expect(bed.logger.logs.some((l) => l.level === "warn")).toBe(true);
  });
});

describe("milestones", () => {
  test("Milestone waits for the turn boundary", async () => {
    const id = await mainOn({});
    await enqueueOk(bed, id, "instruction", "work");
    await until(async () => (await stateOf(bed, id)) === "running");
    answer("high");
    await enqueueOk(bed, id, "instruction", "phase two", { kind: "phase", id: "m-1" });
    expect(bed.port.requestOf(id)?.effort).toBe("medium");
    expect(bed.port.delivered(id)).toHaveLength(1);
    bed.port.finishTurn(id, USAGE);
    await until(() => bed.port.delivered(id).length === 2);
    expect((await bed.repo.find(id))?.effort).toBe("high");
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["work", "phase two"]);
  });

  test("The effort decision is linked to the milestone", async () => {
    const id = await mainOn({});
    answer("high");
    const input = await enqueueOk(bed, id, "instruction", "linked", { kind: "phase", id: "m-5" });
    await until(() => bed.port.delivered(id).length === 1);
    const stored = await bed.repo.triggerOf(input.id);
    const decision = (await bed.deciderStore.listDecisions(CHANGE)).find(
      (d) => d.kind === "effort",
    );
    expect(stored?.outcome).toBe("changed");
    expect(decision).toBeDefined();
    expect(stored?.decisionId).toBe(decision?.id ?? "missing");
  });

  test("A milestone kept without a decision has no decision id", async () => {
    const id = await mainOn({ models: [{ id: "model-a", breaksCache: true }] });
    const input = await enqueueOk(bed, id, "instruction", "gate", { kind: "gate", id: "g-2" });
    await until(() => bed.port.delivered(id).length === 1);
    const stored = await bed.repo.triggerOf(input.id);
    expect(stored?.outcome).toBe("kept");
    expect(stored?.decisionId).toBeNull();
  });

  test("Flagged model is never changed", async () => {
    const id = await mainOn({ models: [{ id: "model-a", breaksCache: true }] });
    await enqueueOk(bed, id, "instruction", "gate", { kind: "gate", id: "g-1" });
    await until(() => bed.port.delivered(id).length === 1);
    expect(effortRequests()).toBe(0);
    expect((await bed.repo.find(id))?.effort).toBe("medium");
  });

  test("Chat message never asks", async () => {
    const id = await mainOn({});
    await enqueueOk(bed, id, "instruction", "hi");
    await until(() => bed.port.delivered(id).length === 1);
    expect(effortRequests()).toBe(0);
  });

  test("A subagent never asks", async () => {
    bed = await createBed({});
    const id = await openIdle(bed, scoutRequest());
    await enqueueOk(bed, id, "instruction", "x", { kind: "phase", id: "m-9" });
    await until(() => bed.port.delivered(id).length === 1);
    expect(effortRequests()).toBe(0);
  });

  test("Same effort sends nothing", async () => {
    const id = await mainOn({});
    answer("medium");
    await enqueueOk(bed, id, "instruction", "same", { kind: "phase", id: "m-2" });
    await until(() => bed.port.delivered(id).length === 1);
    expect((await bed.repo.find(id))?.effort).toBe("medium");
    const rows = await bed.pool.activity(id, { after: 0, limit: 10 });
    expect(rows.filter((r) => r.kind === "effort")).toHaveLength(0);
  });

  test("Failed decision keeps the effort and delivers", async () => {
    const id = await mainOn({});
    bed.decider.failNext("effort", "unavailable");
    await enqueueOk(bed, id, "instruction", "x", { kind: "answer", id: "a-1" });
    await until(() => bed.port.delivered(id).length === 1);
    expect((await bed.repo.find(id))?.effort).toBe("medium");
  });

  test("Cache loss is measured", async () => {
    const id = await mainOn({});
    await enqueueOk(bed, id, "instruction", "one");
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.port.finishTurn(id, { input: 1, output: 1, cacheRead: 500, cacheWrite: 0 });
    await until(async () => (await stateOf(bed, id)) === "idle");
    answer("high");
    await enqueueOk(bed, id, "instruction", "two", { kind: "phase", id: "m-3" });
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.port.finishTurn(id, { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 });
    await until(async () => {
      const models = await bed.pools.listModels();
      return models.some((m) => m.breaksCache === true);
    });
  });

  test("two milestones in a row", async () => {
    const id = await mainOn({});
    await enqueueOk(bed, id, "instruction", "work");
    await until(async () => (await stateOf(bed, id)) === "running");
    answer("high");
    answer("xhigh");
    await enqueueOk(bed, id, "instruction", "m one", { kind: "phase", id: "m-a" });
    await enqueueOk(bed, id, "instruction", "m two", { kind: "gate", id: "m-b" });
    bed.port.finishTurn(id, USAGE);
    await until(() => bed.port.delivered(id).length === 2);
    expect((await bed.repo.find(id))?.effort).toBe("high");
    bed.port.finishTurn(id, USAGE);
    await until(() => bed.port.delivered(id).length === 3);
    expect((await bed.repo.find(id))?.effort).toBe("xhigh");
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["work", "m one", "m two"]);
    const rows = await bed.pool.activity(id, { after: 0, limit: 20 });
    expect(rows.filter((r) => r.kind === "effort").map((r) => r.text)).toEqual([
      "effort medium → high",
      "effort high → xhigh",
    ]);
  });

  test("Milestone absorbs pending triggers", async () => {
    const id = await mainOn({});
    await enqueueOk(bed, id, "instruction", "work");
    await until(async () => (await stateOf(bed, id)) === "running");
    const c = await enqueueOk(bed, id, "instruction", "chat text", { kind: "chat", id: "chat:1" });
    const m = await enqueueOk(bed, id, "instruction", "phase text", { kind: "phase", id: "m-7" });
    answer("high");
    bed.port.finishTurn(id, USAGE);
    await until(() => bed.port.delivered(id).length === 3);
    expect(effortRequests()).toBe(1);
    const stored = [await bed.repo.triggerOf(c.id), await bed.repo.triggerOf(m.id)];
    expect(stored.map((t) => t?.outcome)).toEqual(["changed", "changed"]);
    expect(stored[0]?.decisionId).not.toBeNull();
    expect(stored[0]?.decisionId).toBe(stored[1]?.decisionId ?? "missing");
  });

  test("milestone awaits a running batch", async () => {
    const id = await mainOn({});
    await enqueueOk(bed, id, "instruction", "work");
    await until(async () => (await stateOf(bed, id)) === "running");
    const release = bed.holdEffort();
    answer("high");
    const c = await enqueueOk(bed, id, "instruction", "chat text", { kind: "chat", id: "chat:1" });
    bed.port.emit(id, { kind: "tool-call", name: "t", status: "completed" });
    await Bun.sleep(30);
    const m = await enqueueOk(bed, id, "instruction", "phase text", { kind: "phase", id: "m-8" });
    answer("xhigh");
    bed.port.finishTurn(id, USAGE);
    await Bun.sleep(30);
    expect(bed.port.delivered(id).map((d) => d.text)).not.toContain("phase text");
    release();
    await until(() =>
      bed.port
        .delivered(id)
        .map((d) => d.text)
        .includes("phase text"),
    );
    expect((await bed.repo.triggerOf(c.id))?.outcome).toBe("changed");
    expect((await bed.repo.triggerOf(m.id))?.outcome).toBe("changed");
    expect((await bed.repo.find(id))?.effort).toBe("xhigh");
    const rows = await bed.pool.activity(id, { after: 0, limit: 20 });
    expect(rows.filter((r) => r.kind === "effort").map((r) => r.text)).toEqual([
      "effort medium → high",
      "effort high → xhigh",
    ]);
    expect(effortRequests()).toBe(2);
  });
});

describe("milestones work context", () => {
  test("Milestone of a main session sends the stored brief to the decider transport", async () => {
    const brief = { kind: "change-main", name: "Add export" } as const;
    bed = await createBed({ tier: "deep" });
    bed.decider.answerNext("session", {
      model: { agentId: "agent-a", modelId: "model-a" },
      effort: "medium",
      reason: "fits",
    });
    const id = await openIdle(bed, mainRequest({ brief }));
    bed.progress.phaseOf.set(CHANGE, "review");
    answer("high");
    await enqueueOk(bed, id, "instruction", "phase two", { kind: "phase", id: "m-1" });
    await until(() => effortRequests() === 1);
    const sent = bed.decider.requests[1] as Record<string, unknown>;
    expect(sent["brief"]).toEqual(brief);
    expect(sent["role"]).toBe("main");
    expect(sent["phaseKind"]).toBe("review");
  });

  test("Failed turn read keeps the milestone decision", async () => {
    const id = await mainOn({});
    await enqueueOk(bed, id, "instruction", "work");
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.port.finishTurn(id, USAGE);
    await until(async () => (await stateOf(bed, id)) === "idle");
    bed.repo.latestTurns = async () => {
      throw new Error("db down");
    };
    answer("high");
    await enqueueOk(bed, id, "instruction", "phase two", { kind: "phase", id: "m-1" });
    await until(() => bed.port.delivered(id).length === 2);
    expect(effortRequests()).toBe(1);
    const sent = bed.decider.requests[1] as EffortDecisionRequest;
    expect(sent.timeline?.events.map((e) => e.type)).toEqual(["decided", "input"]);
    expect(bed.logger.logs.some((l) => l.level === "warn" && l.fields?.["part"] === "turns")).toBe(
      true,
    );
    expect((await bed.repo.find(id))?.effort).toBe("high");
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["work", "phase two"]);
  });
});
