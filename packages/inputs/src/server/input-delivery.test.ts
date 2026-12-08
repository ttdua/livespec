import { afterEach, describe, expect, test } from "bun:test";
import type { InputId, SessionId } from "@livespec/contracts";
import type { InputClass } from "../domain/values.ts";
import { sqliteInputsRepositories } from "../store/index.ts";
import {
  failingPort,
  failOnceMarkDelivered,
  primerInputId,
  setupInputs,
  type InputsTestbed,
} from "../testing.ts";
import { createInputDelivery } from "./input-delivery.ts";

let current: InputsTestbed | undefined;
const setup = async (opts: Parameters<typeof setupInputs>[0] = {}) =>
  (current = await setupInputs(opts));
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

let keys = 0;
async function enqueue(t: InputsTestbed, s: SessionId, cls: InputClass): Promise<InputId> {
  keys += 1;
  const { input } = must(
    await t.queue.enqueue({
      projectId: "p-1",
      sessionId: s,
      class: cls,
      text: `${cls} ${keys}`,
      idempotencyKey: `test:${keys}`,
    }),
  );
  return input.id;
}

/** Input ids the fake received for `s`, without the primer that made it running. */
const received = (t: InputsTestbed, s: SessionId) =>
  t.port
    .delivered(s)
    .map((d) => d.inputId)
    .filter((id) => id !== primerInputId(s));

const stateOf = async (t: InputsTestbed, id: InputId) => must(await t.queue.get(id)).state;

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
