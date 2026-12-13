import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import { createBed, modelRef, type Bed } from "../testing/index.ts";
import { mainRequest, openOk, scoutRequest, stateOf, until } from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const idle = (id: Parameters<typeof stateOf>[1]) => async () => (await stateOf(bed, id)) === "idle";

describe("launch", () => {
  test("Decider picks the model", async () => {
    bed = await createBed({ models: [{ id: "model-a" }, { id: "model-b" }] });
    bed.decider.answerNext("session", {
      model: modelRef("model-b"),
      effort: "medium",
      reason: "fits",
    });
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-b"));
    expect(bed.port.requestOf(id)?.effort).toBe("medium");
    expect(bed.decider.requests).toHaveLength(1);
  });

  test("User model skips the decider", async () => {
    bed = await createBed({ models: [{ id: "model-a" }, { id: "model-b" }] });
    const id = await openOk(bed, mainRequest({ userModel: modelRef("model-b") }));
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(0);
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-b"));
  });

  test("Every decider fails", async () => {
    bed = await createBed({ models: [{ id: "model-a" }] });
    bed.decider.stallNext("session");
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
  });

  test("No candidate keeps the session pending", async () => {
    bed = await createBed({ models: [] });
    const id = await openOk(bed, scoutRequest());
    await Bun.sleep(30);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(bed.port.requestOf(id)).toBeUndefined();
    await bed.poolsRepo.saveModels([
      {
        ref: modelRef("model-a"),
        enabled: true,
        available: true,
        thinkingLevels: ["low", "high"],
        tier: "deep",
        scores: { backend: 0.9 },
        cost: { input: 1 },
      },
    ]);
    bed.pools.slots.release(id);
    bed.origin.set("http://127.0.0.1:9");
    await bed.pool.recover("http://127.0.0.1:9");
    await until(idle(id));
  });

  test("Effort is clamped and the user's effort wins", async () => {
    bed = await createBed({
      models: [{ id: "model-a", levels: ["low", "medium", "high", "xhigh"] }],
    });
    const clamped = await openOk(bed, mainRequest({ userEffort: "max", generation: 1 }));
    const chosen = await openOk(bed, mainRequest({ userEffort: "low", generation: 2 }));
    await until(idle(clamped));
    await until(idle(chosen));
    expect(bed.port.requestOf(clamped)?.effort).toBe("xhigh");
    expect(bed.port.requestOf(chosen)?.effort).toBe("low");
  });

  test("Created and failed sessions publish events", async () => {
    bed = await createBed({ models: [{ id: "model-a" }] });
    const first = await openOk(bed, scoutRequest());
    await until(idle(first));
    const created = bed.bus.published.filter((e) => e.type === "session.created");
    expect(created).toHaveLength(1);
    expect(created[0]?.type === "session.created" && created[0].payload).toMatchObject({
      sessionId: first,
      role: "scout",
      model: modelRef("model-a"),
    });
    bed.port.create = async () => err(domainError("unavailable", "cannot start"));
    const second = await openOk(bed, scoutRequest({ taskId: "task-2" }));
    await until(async () => (await stateOf(bed, second)) === "failed");
    const ended = bed.bus.published.filter((e) => e.type === "session.ended");
    expect(ended.map((e) => JSON.stringify(e.payload))).toContain(
      JSON.stringify({ sessionId: second, reason: "failed" }),
    );
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("Launch waits for the origin", async () => {
    bed = await createBed({ originSet: false });
    const id = await openOk(bed, scoutRequest());
    await Bun.sleep(30);
    expect(await stateOf(bed, id)).toBe("pending");
    bed.origin.set("http://127.0.0.1:1");
    await until(idle(id));
  });
});
