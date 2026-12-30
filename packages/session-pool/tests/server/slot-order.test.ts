import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId, type Priority, type SessionId } from "@livespec/contracts";
import { createBed, PROJECT, type Bed } from "../testing/index.ts";
import {
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  replaceOk,
  scoutRequest,
  until,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const change = (n: string): ChangeId => idOf("change", n);
const subject = (n: string) => ({ kind: "change", id: change(n) }) as const;
const minutes = (n: number) => bed.clock.advance(n * 60_000);

/** Opens the running main session of change `n` on a free slot; later changes start later. */
async function runningChange(n: string, priority: Priority = "normal"): Promise<SessionId> {
  const id = await openIdle(
    bed,
    mainRequest({ subject: subject(n), taskId: `change:${n}`, priority }),
  );
  minutes(1);
  return id;
}

/** Holds the only slot with a running turn; `release()` first waits for a scheduler pass (a no-op resume event), then ends the turn. */
async function holdSlot(): Promise<() => Promise<void>> {
  const holder = await openIdle(bed, scoutRequest({ subject: subject("holder"), taskId: "hold" }));
  await enqueueOk(bed, holder, "signal", "work");
  await until(async () => (await bed.repo.find(holder))?.state === "running");
  return async () => {
    await publish("change.resumed", "holder");
    bed.port.finishTurn(holder);
  };
}

/** Session ids in the order the agent sessions were created. */
function createdOrder(): SessionId[] {
  const created: SessionId[] = [];
  const create = bed.port.create.bind(bed.port);
  bed.port.create = async (req) => {
    created.push(req.sessionId);
    return create(req);
  };
  return created;
}

const scout = (n: string, taskId: string) => scoutRequest({ subject: subject(n), taskId });
const waiting = (id: SessionId) => async () => (await bed.repo.find(id))?.state === "pending";

const publish = (type: "change.paused" | "change.resumed", n: string) =>
  bed.bus.publish([
    {
      id: bed.ids.next("event"),
      type,
      occurredAt: bed.clock.now(),
      projectId: PROJECT,
      payload: { changeId: change(n) },
    },
  ]);
const setPriority = (n: string, priority: Priority) =>
  bed.bus.publish([
    {
      id: bed.ids.next("event"),
      type: "change.priority-changed",
      occurredAt: bed.clock.now(),
      projectId: PROJECT,
      payload: { changeId: change(n), priority },
    },
  ]);

describe("slot order", () => {
  test("Running change goes before a new change", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    await runningChange("x");
    await runningChange("z");
    const release = await holdSlot();
    const created = createdOrder();
    const y = await openOk(bed, mainRequest({ subject: subject("y"), taskId: "change:y" }));
    const first = await openOk(bed, mainRequest({ subject: subject("w"), taskId: "change:w" }));
    const w = await replaceOk(bed, first);
    const z = await openOk(bed, scout("z", "z-impl"));
    const x = await openOk(bed, scout("x", "x-review"));
    await until(waiting(x));
    await release();
    await until(() => created.length === 4);
    expect(created).toEqual([x, z, w, y]);
  });

  test("Priority orders a tier", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    await runningChange("a", "normal");
    await runningChange("b", "urgent");
    const release = await holdSlot();
    const created = createdOrder();
    const a = await openOk(bed, { ...scout("a", "a-1"), priority: "normal" });
    const b = await openOk(bed, { ...scout("b", "b-1"), priority: "urgent" });
    await release();
    await until(() => created.length === 2);
    expect(created).toEqual([b, a]);
  });

  test("Paused change waits", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    await runningChange("x");
    const release = await holdSlot();
    const created = createdOrder();
    const x = await openOk(bed, scout("x", "x-1"));
    await publish("change.paused", "x");
    await release();
    await Bun.sleep(40);
    expect(created).toEqual([]);
    expect((await bed.repo.find(x))?.paused).toBe(true);
    await publish("change.resumed", "x");
    await until(() => created.length === 1);
    expect(created).toEqual([x]);
  });

  test("Priority change reaches waiting sessions", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    await runningChange("a");
    await runningChange("b");
    const release = await holdSlot();
    const created = createdOrder();
    const a = await openOk(bed, scout("a", "a-1"));
    const b = await openOk(bed, scout("b", "b-1"));
    await setPriority("b", "high");
    await release();
    await until(() => created.length === 2);
    expect(created).toEqual([b, a]);
  });

  test("A launch opened while the change is paused waits until it is resumed", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    await runningChange("x");
    await publish("change.paused", "x");
    const created = createdOrder();
    const x = await openOk(bed, scout("x", "x-late"));
    await Bun.sleep(40);
    expect(created).toEqual([]);
    expect((await bed.repo.find(x))?.paused).toBe(true);
    await publish("change.resumed", "x");
    await until(() => created.length === 1);
  });

  test("A session opened after a priority change inherits it", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    await runningChange("a");
    await runningChange("b");
    await setPriority("b", "urgent");
    const release = await holdSlot();
    const created = createdOrder();
    const a = await openOk(bed, scout("a", "a-1"));
    const b = await openOk(bed, scout("b", "b-1"));
    expect((await bed.repo.find(b))?.priority).toBe("urgent");
    await release();
    await until(() => created.length === 2);
    expect(created).toEqual([b, a]);
  });

  test("A replacement main session of a paused change is held", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    const main = await runningChange("x");
    await publish("change.paused", "x");
    const next = await replaceOk(bed, main);
    expect((await bed.repo.find(next))?.paused).toBe(true);
  });

  test("a wake of a running change goes before a launch of a new change", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    const main = await runningChange("x");
    const release = await holdSlot();
    const created = createdOrder();
    const fresh = await openOk(bed, mainRequest({ subject: subject("n"), taskId: "change:n" }));
    await enqueueOk(bed, main, "signal", "wake");
    await release();
    await until(() => bed.port.delivered(main).length === 1);
    expect(created).toEqual([]);
    expect(await bed.repo.find(fresh).then((r) => r?.state)).toBe("pending");
  });
});
