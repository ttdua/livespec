import { describe, expect, test } from "bun:test";
import { signalStream } from "../../../apps/web/src/lib/server/live/signal-stream.ts";

function setup(abort = new AbortController()) {
  let fire: () => void = () => undefined;
  let subscribed = 0;
  let unsubscribed = 0;
  const subscribe = (onSignal: () => void) => {
    subscribed++;
    fire = onSignal;
    return () => {
      unsubscribed++;
    };
  };
  return {
    abort,
    it: signalStream(subscribe, abort.signal),
    fire: () => fire(),
    counts: () => ({ subscribed, unsubscribed }),
  };
}

describe("signalStream", () => {
  test("coalesces signals that arrive while not reading", async () => {
    const s = setup();
    s.fire();
    s.fire();
    s.fire();
    expect((await s.it.next()).done).toBe(false);
    const second = s.it.next();
    s.fire();
    expect((await second).done).toBe(false);
  });

  test("return unsubscribes once", async () => {
    const s = setup();
    await s.it.return?.();
    await s.it.return?.();
    expect(s.counts().unsubscribed).toBe(1);
    expect((await s.it.next()).done).toBe(true);
  });

  test("abort while waiting unsubscribes and ends the pending next()", async () => {
    const s = setup();
    const pending = s.it.next();
    s.abort.abort();
    expect((await pending).done).toBe(true);
    expect(s.counts().unsubscribed).toBe(1);
  });

  test("an already-aborted signal yields nothing and never subscribes", async () => {
    const controller = new AbortController();
    controller.abort();
    const s = setup(controller);
    expect((await s.it.next()).done).toBe(true);
    expect(s.counts()).toEqual({ subscribed: 0, unsubscribed: 0 });
  });
});
