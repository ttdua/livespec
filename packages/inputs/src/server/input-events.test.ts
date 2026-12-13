import { describe, expect, test } from "bun:test";
import type { DomainEvent } from "@livespec/contracts";
import { enqueue, must, testbeds } from "../../test/delivery-fixtures.ts";
import { sqliteInputsRepositories } from "../store/index.ts";
import { failingMarkRead, failOnceMarkDelivered, type InputsTestbed } from "../testing.ts";

const setup = testbeds();

const stateEvents = (t: InputsTestbed) =>
  t.bus.published.filter(
    (e): e is Extract<DomainEvent, { type: "input.state-changed" }> =>
      e.type === "input.state-changed",
  );

describe("acknowledge events", () => {
  test("Refused or repeated changes publish nothing", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const id = await enqueue(t, s, "instruction");
    expect((await t.queue.acknowledge(id)).ok).toBe(false);
    expect(stateEvents(t)).toEqual([]);
  });

  test("delivered instruction acknowledged twice publishes one acknowledged event", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const id = await enqueue(t, s, "instruction");
    must(await t.delivery.deliver(s, { wake: true }));
    must(await t.queue.acknowledge(id));
    must(await t.queue.acknowledge(id));
    const acked = stateEvents(t).filter((e) => e.payload.state === "acknowledged");
    expect(acked.map((e) => e.payload)).toEqual([
      { inputId: id, sessionId: s, state: "acknowledged" },
    ]);
  });
});

describe("delivery events", () => {
  test("two deliveries publish two delivered events in order", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const a = await enqueue(t, s, "notice");
    const b = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    expect(stateEvents(t).map((e) => [e.payload.inputId, e.payload.state])).toEqual([
      [a, "delivered"],
      [b, "delivered"],
    ]);
  });

  test("Events follow commit", async () => {
    const t = await setup({ repos: failOnceMarkDelivered(sqliteInputsRepositories, 2) });
    const s = await t.openSession("s-1", "running");
    const a = await enqueue(t, s, "notice");
    await enqueue(t, s, "signal");
    expect((await t.delivery.deliver(s, { wake: true })).ok).toBe(false);
    expect(stateEvents(t).map((e) => e.payload.inputId)).toEqual([a]);
  });

  test("a delivery that hands nothing publishes nothing", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    await enqueue(t, s, "notice");
    must(await t.delivery.deliver(s, { wake: false }));
    expect(stateEvents(t)).toEqual([]);
  });

  test("a throwing handler leaves the result ok", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    await enqueue(t, s, "notice");
    t.bus.subscribe("input.state-changed", () => {
      throw new Error("handler boom");
    });
    expect((await t.delivery.deliver(s, { wake: true })).ok).toBe(true);
  });

  test("Handler may deliver again", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    await enqueue(t, s, "notice");
    let again: Promise<unknown> | undefined;
    t.bus.subscribe("input.state-changed", async () => {
      if (again !== undefined) return;
      again = t.delivery.deliver(s, { wake: true });
      await again;
    });
    expect((await t.delivery.deliver(s, { wake: true })).ok).toBe(true);
    expect(again).toBeDefined();
  });
});

describe("read events", () => {
  test("a waking Input publishes read once the turn starts", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    t.delivery.watch(s);
    const id = await enqueue(t, s, "answer");
    must(await t.delivery.deliver(s, { wake: true }));
    await t.delivery.settled(s);
    expect(
      stateEvents(t).map((e) => [e.payload.inputId, e.payload.state, e.payload.sessionId]),
    ).toEqual([
      [id, "delivered", s],
      [id, "read", s],
    ]);
  });

  test("a steered Input publishes read when the turn completes", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    const id = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    await t.delivery.settled(s);
    expect(stateEvents(t).map((e) => e.payload.state)).toEqual(["delivered"]);
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    expect(stateEvents(t).map((e) => [e.payload.inputId, e.payload.state])).toEqual([
      [id, "delivered"],
      [id, "read"],
    ]);
  });

  test("a failing markRead publishes nothing", async () => {
    const t = await setup({ repos: failingMarkRead(sqliteInputsRepositories) });
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    expect(stateEvents(t).map((e) => e.payload.state)).toEqual(["delivered"]);
  });
});

describe("transfer events", () => {
  test("Transfer publishes per moved Input", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1", "running");
    const s2 = await t.openSession("s-2");
    t.delivery.watch(s1);
    const read = await enqueue(t, s1, "signal");
    must(await t.delivery.deliver(s1, { wake: true }));
    t.port.finishTurn(s1);
    await t.delivery.settled(s1);
    const a = await enqueue(t, s1, "instruction");
    const b = await enqueue(t, s1, "notice");
    const before = stateEvents(t).length;
    expect(must(await t.delivery.transfer(s1, s2))).toEqual([a, b]);
    const events = stateEvents(t).slice(before);
    expect(events.map((e) => [e.payload.inputId, e.payload.sessionId, e.payload.state])).toEqual([
      [a, s2, "transferred"],
      [b, s2, "transferred"],
    ]);
    expect(events.every((e) => e.projectId === "p-1")).toBe(true);
    expect(events.some((e) => e.payload.inputId === read)).toBe(false);
  });

  test("Refused or repeated changes publish nothing", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    await enqueue(t, s, "instruction");
    expect((await t.delivery.transfer(s, s)).ok).toBe(false);
    expect(stateEvents(t)).toEqual([]);
  });
});

describe("requeue events", () => {
  test("Requeue publishes per requeued Input", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1");
    t.delivery.watch(s1);
    const read = await enqueue(t, s1, "signal");
    must(await t.delivery.deliver(s1, { wake: true })); // read at turn start
    await t.delivery.settled(s1);
    const a = await enqueue(t, s1, "instruction");
    const b = await enqueue(t, s1, "notice");
    must(await t.delivery.deliver(s1, { wake: true })); // steered, unread
    const before = stateEvents(t).length;
    expect(must(await t.delivery.requeue(s1))).toEqual([a, b]);
    const events = stateEvents(t).slice(before);
    expect(events.map((e) => [e.payload.inputId, e.payload.sessionId, e.payload.state])).toEqual([
      [a, s1, "requeued"],
      [b, s1, "requeued"],
    ]);
    expect(events.some((e) => e.payload.inputId === read)).toBe(false);
  });
});

describe("lifecycle events", () => {
  test("Lifecycle publishes one event per transition", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    const id = await enqueue(t, s, "instruction");
    must(await t.delivery.deliver(s, { wake: true }));
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    must(await t.queue.acknowledge(id));
    must(await t.queue.acknowledge(id));
    const mine = t.bus.published.filter((e) => "inputId" in e.payload && e.payload.inputId === id);
    expect(mine.map((e) => [e.type, "state" in e.payload ? e.payload.state : undefined])).toEqual([
      ["input.queued", undefined],
      ["input.state-changed", "delivered"],
      ["input.state-changed", "read"],
      ["input.state-changed", "acknowledged"],
    ]);
    expect(stateEvents(t).every((e) => e.payload.sessionId === s)).toBe(true);
  });
});
