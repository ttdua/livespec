import { describe, expect, test } from "bun:test";
import type { DomainEvent } from "@livespec/contracts";
import { enqueue, must, testbeds } from "../../test/delivery-fixtures.ts";
import { sqliteInputsRepositories } from "../store/index.ts";
import { failOnceMarkDelivered, type InputsTestbed } from "../testing.ts";

const setup = testbeds();

const stateEvents = (t: InputsTestbed) =>
  t.bus.published.filter((e) => e.type === "input.state-changed") as Extract<
    DomainEvent,
    { type: "input.state-changed" }
  >[];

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
    t.bus.subscribe("input.state-changed", () => {
      if (again !== undefined) return;
      again = t.delivery.deliver(s, { wake: true });
      return again as Promise<void>;
    });
    expect((await t.delivery.deliver(s, { wake: true })).ok).toBe(true);
    expect(again).toBeDefined();
  });
});
