import { describe, expect, test } from "bun:test";
import {
  enqueue,
  kindsOf,
  must,
  received,
  stateOf,
  testbeds,
} from "../../test/delivery-fixtures.ts";
import { createInputDelivery } from "./input-delivery.ts";
import { gatedPort, setupInputs } from "../testing.ts";

const setup = testbeds();

describe("requeue", () => {
  test("Unread Inputs return to the queue", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    t.delivery.watch(s);
    const b = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true })); // read at turn start
    const a = await enqueue(t, s, "instruction");
    must(await t.delivery.deliver(s, { wake: true })); // steered, unread
    await t.delivery.settled(s);
    const c = await enqueue(t, s, "instruction");
    expect([await stateOf(t, a), await stateOf(t, b)]).toEqual(["delivered", "read"]);

    expect(must(await t.delivery.requeue(s))).toEqual([a]);

    expect(await stateOf(t, a)).toBe("queued");
    expect(await stateOf(t, b)).toBe("read");
    expect(await stateOf(t, c)).toBe("queued");
    expect(await kindsOf(t, a)).toEqual(["queued", "delivered", "requeued"]);

    // The agent restarted: a fresh fake over the same store, idle session.
    const fresh = await setupInputs({ db: t.deps.db });
    try {
      expect(await fresh.openSession("s-1")).toBe(s);
      must(await fresh.delivery.deliver(s, { wake: true }));
      expect(received(fresh, s)).toEqual([a, c]);
    } finally {
      await fresh.dispose();
    }
  });

  test("Nothing to requeue", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    await enqueue(t, s, "instruction");
    const events = t.bus.published.length;
    expect(must(await t.delivery.requeue(s))).toEqual([]);
    expect(t.bus.published).toHaveLength(events);
  });

  test("Requeue is part of the history", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const a = await enqueue(t, s, "instruction");
    must(await t.delivery.deliver(s, { wake: true }));
    must(await t.delivery.requeue(s));
    must(await t.delivery.deliver(s, { wake: true }));
    const history = must(await t.queue.history(a));
    expect(history.map((h) => [h.kind, h.sessionId])).toEqual([
      ["queued", s],
      ["delivered", s],
      ["requeued", s],
      ["delivered", s],
    ]);
  });

  test("Requeued Input is handed once more", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const a = await enqueue(t, s, "instruction");
    must(await t.delivery.deliver(s, { wake: true }));
    must(await t.delivery.requeue(s));
    const fresh = await setupInputs({ db: t.deps.db });
    try {
      const sid = await fresh.openSession("s-1", "running");
      expect(sid).toBe(s);
      must(await fresh.delivery.deliver(s, { wake: true }));
      must(await fresh.delivery.deliver(s, { wake: true }));
      expect(received(fresh, s)).toEqual([a]);
      expect(await stateOf(fresh, a)).toBe("delivered");
    } finally {
      await fresh.dispose();
    }
  });

  test("requeue waits for a running delivery", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const a = await enqueue(t, s, "instruction");
    const gate = gatedPort(t.port);
    const delivery = createInputDelivery({ ...t.deps, port: gate.port });
    const delivering = delivery.deliver(s, { wake: true });
    const requeueing = delivery.requeue(s);
    gate.release();
    must(await delivering);
    expect(must(await requeueing)).toEqual([a]);
    expect(await stateOf(t, a)).toBe("queued");
  });
});
