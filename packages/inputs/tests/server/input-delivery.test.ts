import { describe, expect, test } from "bun:test";
import { idOf, type AgentSessionPort, type SessionId } from "@livespec/contracts";
import { sqliteInputsRepositories, type InputsRepositories } from "../../src/store/index.ts";
import {
  failingPort,
  failOnceMarkDelivered,
  gatedPort,
  portMethods,
  type InputsTestbed,
} from "../testing.ts";
import { enqueue, must, received, stateOf, testbeds } from "../delivery-fixtures.ts";
import { createInputDelivery } from "../../src/server/input-delivery.ts";

const setup = testbeds();

/** Lets every pending promise and I/O callback run. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

/** Repositories whose `listBySession` always throws. */
const failingListBySession =
  (repos: InputsRepositories): InputsRepositories =>
  (db) => {
    const bound = repos(db);
    return {
      ...bound,
      inputs: {
        ...bound.inputs,
        listBySession: async () => {
          throw new Error("scripted listBySession failure");
        },
      },
    };
  };

const portState = async (t: InputsTestbed, s: SessionId) => must(await t.port.state(s));

describe("Delivery stops at a held Input", () => {
  test("Running session stops before the held Input", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const a = await enqueue(t, s, "signal");
    const b = await enqueue(t, s, "answer");
    const c = await enqueue(t, s, "notice");
    const report = must(await t.delivery.deliver(s, { wake: true, holdAt: b }));
    expect(report.delivered.map((d) => d.inputId)).toEqual([a]);
    expect(received(t, s)).toEqual([a]);
    expect([await stateOf(t, a), await stateOf(t, b), await stateOf(t, c)]).toEqual([
      "delivered",
      "queued",
      "queued",
    ]);
  });

  test("Held Input first hands nothing", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    const b = await enqueue(t, s, "answer");
    const c = await enqueue(t, s, "signal");
    expect(must(await t.delivery.deliver(s, { wake: true, holdAt: b })).delivered).toEqual([]);
    expect(received(t, s)).toEqual([]);
    expect([await stateOf(t, b), await stateOf(t, c)]).toEqual(["queued", "queued"]);
  });

  test("Unknown held Input is ignored", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const settled = await enqueue(t, s, "instruction");
    must(await t.delivery.deliver(s, { wake: true }));
    must(await t.queue.acknowledge(settled)); // no longer queued; the session keeps running
    expect(await stateOf(t, settled)).toBe("acknowledged");
    const signal = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true, holdAt: settled }));
    expect(received(t, s)).toEqual([settled, signal]);
    expect(await stateOf(t, signal)).toBe("delivered");
  });
});

describe("Delivery can be stopped between Inputs", () => {
  test("Check stops the batch", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const a = await enqueue(t, s, "signal");
    const b = await enqueue(t, s, "signal");
    const asked: string[] = [];
    const report = must(
      await t.delivery.deliver(s, {
        wake: true,
        proceed: async (input) => asked.push(input.id) === 1,
      }),
    );
    expect(report.delivered.map((d) => d.inputId)).toEqual([a]);
    expect(asked).toEqual([a, b]);
    expect(received(t, s)).toEqual([a]);
    expect([await stateOf(t, a), await stateOf(t, b)]).toEqual(["delivered", "queued"]);
  });

  test("a check that throws is store-failed and hands nothing", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    const a = await enqueue(t, s, "signal");
    const result = await t.delivery.deliver(s, {
      wake: true,
      proceed: async () => {
        throw new Error("scripted check failure");
      },
    });
    expect(result).toMatchObject({ ok: false, error: { code: "store-failed" } });
    expect(received(t, s)).toEqual([]);
    expect(await stateOf(t, a)).toBe("queued");
  });
});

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
    const gate = gatedPort(t.port);
    const calls: string[] = [];
    const spy: AgentSessionPort = {
      ...gate.port,
      state: (id) => {
        calls.push("state");
        return gate.port.state(id);
      },
      deliver: (id, input) => {
        calls.push(`deliver ${input.inputId}`);
        return gate.port.deliver(id, input);
      },
    };
    const delivery = createInputDelivery({ ...t.deps, port: spy });
    const first = delivery.deliver(s, { wake: true });
    const second = delivery.deliver(s, { wake: true });
    await settle();
    // The first delivery is held inside its first port.deliver; the second must not start.
    expect(calls).toEqual(["state", `deliver ${ids[0]}`]);
    gate.release();
    const [a, b] = await Promise.all([first, second]);
    expect(must(a).delivered.map((d) => d.inputId)).toEqual(ids);
    expect(must(b).delivered).toEqual([]);
    expect(received(t, s)).toEqual(ids);
  });

  test("store read failure returns store-failed", async () => {
    const t = await setup({ repos: failingListBySession(sqliteInputsRepositories) });
    const s = await t.openSession("s-1", "running");
    const r = await t.delivery.deliver(s, { wake: true });
    expect(r.ok === false && r.error.code).toBe("store-failed");
    expect(received(t, s)).toEqual([]);
  });

  test("throwing port maps to failed", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    await enqueue(t, s, "answer");
    const throwing: AgentSessionPort = {
      ...portMethods(t.port),
      deliver: async () => {
        throw new Error("transport broke");
      },
    };
    const r = await createInputDelivery({ ...t.deps, port: throwing }).deliver(s, { wake: true });
    expect(r.ok === false && r.error.code).toBe("failed");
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
    const s = idOf("session", "s-9");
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
