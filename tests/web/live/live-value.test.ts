import { describe, expect, test } from "bun:test";
import { liveValue } from "../../../apps/web/src/lib/server/live/live-value.ts";

describe("liveValue", () => {
  test("subscribes before the first read", async () => {
    const abort = new AbortController();
    let n = 0;
    const gen = liveValue(
      async () => ++n,
      (onSignal) => {
        onSignal(); // a change landing during subscription must not be lost
        return () => {};
      },
      abort.signal,
    );
    expect((await gen.next()).value).toBe(1);
    expect((await gen.next()).value).toBe(2);
    abort.abort();
    expect((await gen.next()).done).toBe(true);
  });

  test("does not repeat an equal value", async () => {
    const abort = new AbortController();
    let fire: () => void = () => undefined;
    const values = [1, 1, 2];
    let i = 0;
    const gen = liveValue(
      async () => values[Math.min(i++, 2)] as number,
      (onSignal) => {
        fire = onSignal;
        return () => {};
      },
      abort.signal,
    );
    expect((await gen.next()).value).toBe(1);
    const next = gen.next();
    fire(); // re-reads 1: skipped
    await Promise.resolve();
    fire(); // reads 2
    await Bun.sleep(0);
    expect((await next).value).toBe(2);
  });

  test("abort ends it and unsubscribes", async () => {
    const abort = new AbortController();
    let unsubscribed = 0;
    const gen = liveValue(
      async () => 1,
      () => () => {
        unsubscribed++;
      },
      abort.signal,
    );
    await gen.next();
    const pending = gen.next();
    abort.abort();
    expect((await pending).done).toBe(true);
    expect(unsubscribed).toBe(1);
  });
});
