import { describe, expect, test } from "bun:test";
import { ZERO_USAGE } from "@livespec/contracts";
import { sqliteInputsRepositories } from "../../src/store/index.ts";
import { failingMarkRead } from "../testing.ts";
import { enqueue, kindsOf, must, stateOf, testbeds } from "../delivery-fixtures.ts";

const setup = testbeds();

describe("read tracking", () => {
  test("Waking Input is read at turn start", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    t.delivery.watch(s);
    const answer = await enqueue(t, s, "answer");
    must(await t.delivery.deliver(s, { wake: true }));
    await t.delivery.settled(s);
    expect(await stateOf(t, answer)).toBe("read");
  });

  test("Steered Input is read when the turn completes", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    const signal = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    await t.delivery.settled(s);
    expect(await stateOf(t, signal)).toBe("delivered");
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    expect(await stateOf(t, signal)).toBe("read");
  });

  test("Interrupted turn leaves Inputs unread", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    const signal = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    must(await t.port.interrupt(s));
    await t.delivery.settled(s);
    expect(await stateOf(t, signal)).toBe("delivered");
    const before = t.port.delivered(s);
    expect(must(await t.delivery.deliver(s, { wake: true })).delivered).toEqual([]);
    expect(t.port.delivered(s)).toEqual([...before]);
  });

  test("failed turn leaves Inputs delivered", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    const signal = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    t.port.emit(s, { kind: "turn-ended", reason: "failed", usage: ZERO_USAGE });
    await t.delivery.settled(s);
    expect(await stateOf(t, signal)).toBe("delivered");
  });

  test("Read failure is logged, not thrown", async () => {
    const t = await setup({ repos: failingMarkRead(sqliteInputsRepositories) });
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    expect(() => t.port.finishTurn(s)).not.toThrow();
    await t.delivery.settled(s);
    const warns = t.logger.logs.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields?.["sessionId"]).toBe(s);
  });

  test("a failure of the read handling itself is logged", async () => {
    const t = await setup({ repos: failingMarkRead(sqliteInputsRepositories) });
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    const warn = t.logger.warn;
    let calls = 0;
    t.logger.warn = (msg, fields) => {
      calls += 1;
      if (calls === 1) throw new TypeError("logger down");
      warn(msg, fields);
    };
    expect(() => t.port.finishTurn(s)).not.toThrow();
    await t.delivery.settled(s);
    expect(t.logger.logs.filter((l) => l.level === "warn")).toEqual([
      {
        level: "warn",
        msg: "input read update failed",
        fields: { sessionId: s, error: "TypeError" },
      },
    ]);
  });

  test("a failing warn in the read handling does not end unhandled", async () => {
    const t = await setup({ repos: failingMarkRead(sqliteInputsRepositories) });
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    t.logger.warn = () => {
      throw new TypeError("logger down");
    };
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      expect(() => t.port.finishTurn(s)).not.toThrow();
      await t.delivery.settled(s);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  test("turn-started during deliver records delivered then read", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    t.delivery.watch(s);
    const answer = await enqueue(t, s, "answer");
    must(await t.delivery.deliver(s, { wake: true }));
    await t.delivery.settled(s);
    expect(await kindsOf(t, answer)).toEqual(["queued", "delivered", "read"]);
  });

  test("watch twice records one read transition", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    t.delivery.watch(s);
    const signal = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    expect(await kindsOf(t, signal)).toEqual(["queued", "delivered", "read"]);
  });

  test("Unwatched session records no read", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    const answer = await enqueue(t, s, "answer");
    must(await t.delivery.deliver(s, { wake: true }));
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    expect(await stateOf(t, answer)).toBe("delivered");
  });

  test("unsubscribed watch records no read", async () => {
    const t = await setup();
    const s = await t.openSession("s-1");
    const stop = t.delivery.watch(s);
    stop();
    const answer = await enqueue(t, s, "answer");
    must(await t.delivery.deliver(s, { wake: true }));
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    expect(await stateOf(t, answer)).toBe("delivered");
  });

  test("interrupted Input is read when a later turn completes", async () => {
    const t = await setup();
    const s = await t.openSession("s-1", "running");
    t.delivery.watch(s);
    const signal = await enqueue(t, s, "signal");
    must(await t.delivery.deliver(s, { wake: true }));
    must(await t.port.interrupt(s));
    await enqueue(t, s, "answer");
    must(await t.delivery.deliver(s, { wake: true }));
    t.port.finishTurn(s);
    await t.delivery.settled(s);
    expect(await stateOf(t, signal)).toBe("read");
  });
});
