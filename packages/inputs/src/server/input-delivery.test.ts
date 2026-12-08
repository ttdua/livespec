import { describe, expect, test } from "bun:test";
import type { SessionId } from "@livespec/contracts";
import { sqliteInputsRepositories } from "../store/index.ts";
import { failingPort, failOnceMarkDelivered, type InputsTestbed } from "../testing.ts";
import { enqueue, must, received, stateOf, testbeds } from "./delivery-fixtures.ts";
import { createInputDelivery } from "./input-delivery.ts";

const setup = testbeds();

const portState = async (t: InputsTestbed, s: SessionId) => must(await t.port.state(s));

describe("deliver", () => {
  test("Running session is steered", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const notice = await enqueue(t, s, "notice");
    const signal = await enqueue(t, s, "signal");
    const report = must(await t.delivery.deliver(s, { wake: true }));
    expect(report.delivered).toEqual([
      { inputId: notice, result: "steered" },
      { inputId: signal, result: "steered" },
    ]);
    expect(received(t, s)).toEqual([notice, signal]);
    expect(await stateOf(t, notice)).toBe("delivered");
    expect(await stateOf(t, signal)).toBe("delivered");
  });

  test("Notice does not wake an idle session", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    const notice = await enqueue(t, s, "notice");
    expect(must(await t.delivery.deliver(s, { wake: true })).delivered).toEqual([]);
    expect(received(t, s)).toEqual([]);
    expect(await portState(t, s)).toBe("idle");
    expect(await stateOf(t, notice)).toBe("queued");
  });

  test("Notice is delivered with the next turn", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    const notice = await enqueue(t, s, "notice");
    const answer = await enqueue(t, s, "answer");
    const report = must(await t.delivery.deliver(s, { wake: true }));
    expect(report.delivered).toEqual([
      { inputId: notice, result: "started" },
      { inputId: answer, result: "steered" },
    ]);
    expect(await stateOf(t, notice)).toBe("delivered");
    expect(await stateOf(t, answer)).toBe("delivered");
  });

  test("Waking not allowed", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    const answer = await enqueue(t, s, "answer");
    expect(must(await t.delivery.deliver(s, { wake: false })).delivered).toEqual([]);
    expect(received(t, s)).toEqual([]);
    expect(await stateOf(t, answer)).toBe("queued");
  });

  test("Closed session receives nothing", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "closed");
    const answer = await enqueue(t, s, "answer");
    expect(must(await t.delivery.deliver(s, { wake: true })).delivered).toEqual([]);
    expect(received(t, s)).toEqual([]);
    expect(await stateOf(t, answer)).toBe("queued");
  });

  test("Inputs are delivered in enqueue order", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const ids = [
      await enqueue(t, s, "signal"),
      await enqueue(t, s, "answer"),
      await enqueue(t, s, "instruction"),
    ];
    must(await t.delivery.deliver(s, { wake: true }));
    expect(received(t, s)).toEqual(ids);
  });

  test("Repeated delivery hands nothing new", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const id = await enqueue(t, s, "answer");
    must(await t.delivery.deliver(s, { wake: true }));
    expect(must(await t.delivery.deliver(s, { wake: true })).delivered).toEqual([]);
    expect(received(t, s)).toEqual([id]);
  });

  test("Concurrent deliveries do not duplicate", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const ids = [await enqueue(t, s, "answer"), await enqueue(t, s, "signal")];
    const [a, b] = await Promise.all([
      t.delivery.deliver(s, { wake: true }),
      t.delivery.deliver(s, { wake: true }),
    ]);
    const handed = [...must(a).delivered, ...must(b).delivered].map((d) => d.inputId);
    expect(handed).toEqual(ids);
    expect(received(t, s)).toEqual(ids);
  });

  test("Crash between send and record", async () => {
    const t = await setup({ repos: failOnceMarkDelivered(sqliteInputsRepositories) });
    const s = await t.openSession("s-1");
    const id = await enqueue(t, s, "answer");
    const first = await t.delivery.deliver(s, { wake: true });
    expect(first.ok === false && first.error.code).toBe("store-failed");
    expect(await stateOf(t, id)).toBe("queued");
    const retry = must(await t.delivery.deliver(s, { wake: true }));
    expect(retry.delivered).toEqual([{ inputId: id, result: "started" }]);
    expect(t.port.delivered(s)).toHaveLength(1);
    expect(await stateOf(t, id)).toBe("delivered");
  });

  test("Port failure stops the batch", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const first = await enqueue(t, s, "answer");
    const second = await enqueue(t, s, "signal");
    const third = await enqueue(t, s, "instruction");
    const delivery = createInputDelivery({ ...t.deps, port: failingPort(t.port, 2) });
    const r = await delivery.deliver(s, { wake: true });
    expect(r.ok === false && r.error.code).toBe("unavailable");
    expect(await stateOf(t, first)).toBe("delivered");
    expect(await stateOf(t, second)).toBe("queued");
    expect(await stateOf(t, third)).toBe("queued");
    expect(received(t, s)).toEqual([first]);
  });

  test("Transitions form the history", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    const t0 = t.clock.now();
    const id = await enqueue(t, s, "instruction");
    t.clock.advance(1000);
    must(await t.delivery.deliver(s, { wake: true }));
    t.clock.advance(1000);
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    t.clock.advance(1000);
    must(await t.queue.acknowledge(id));
    const history = must(await t.queue.history(id));
    expect(history.map((h) => [h.kind, h.sessionId, h.at.getTime() - t0.getTime()])).toEqual([
      ["queued", s, 0],
      ["delivered", s, 1000],
      ["read", s, 2000],
      ["acknowledged", s, 3000],
    ]);
    expect(history[1]?.delivery).toBe("steered");
  });

  test("unknown session returns not-found and keeps Inputs queued", async () => {
    const t = await setup();
    const s = "s-9" as SessionId;
    const id = await enqueue(t, s, "answer");
    const r = await t.delivery.deliver(s, { wake: true });
    expect(r.ok === false && r.error.code).toBe("not-found");
    expect(await stateOf(t, id)).toBe("queued");
  });

  test("records an inputs.deliver span with session.id and inputs.count", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    await enqueue(t, s, "answer");
    await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    const span = t.tracer.spans.find((x) => x.name === "inputs.deliver");
    expect(span?.attributes).toMatchObject({ "session.id": s, "inputs.count": 2 });
  });
});
