import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createSessionChains } from "../../src/server/session-chain.ts";

const A = idOf("session", "s-a");
const B = idOf("session", "s-b");

/** Lets every pending promise callback run. */
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function gate() {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

describe("createSessionChains", () => {
  test("two runs on one id execute one after another", async () => {
    const chains = createSessionChains();
    const log: string[] = [];
    const g = gate();
    const first = chains.run([A], async () => {
      log.push("start-1");
      await g.opened;
      log.push("end-1");
    });
    const second = chains.run([A], async () => {
      log.push("start-2");
    });
    await tick();
    expect(log).toEqual(["start-1"]);
    g.open();
    await Promise.all([first, second]);
    expect(log).toEqual(["start-1", "end-1", "start-2"]);
  });

  test("runs on different ids overlap", async () => {
    const chains = createSessionChains();
    const g = gate();
    const held = chains.run([A], () => g.opened);
    expect(await chains.run([B], async () => "b")).toBe("b");
    g.open();
    await held;
  });

  test("a run on [a, b] waits for both", async () => {
    const chains = createSessionChains();
    const ga = gate();
    const gb = gate();
    const onA = chains.run([A], () => ga.opened);
    const onB = chains.run([B], () => gb.opened);
    let started = false;
    const both = chains.run([A, B], async () => {
      started = true;
    });
    ga.open();
    await onA;
    await tick();
    expect(started).toBe(false);
    gb.open();
    await Promise.all([onB, both]);
    expect(started).toBe(true);
  });

  test("concurrent runs on [a, b] and [b, a] both complete", async () => {
    const chains = createSessionChains();
    const g = gate();
    const held = chains.run([A], () => g.opened);
    const ab = chains.run([A, B], async () => "ab");
    const ba = chains.run([B, A], async () => "ba");
    g.open();
    expect(await Promise.all([held, ab, ba])).toEqual([undefined, "ab", "ba"]);
  });

  test("a throwing run does not block the next", async () => {
    const chains = createSessionChains();
    const failing = chains.run([A], async () => {
      throw new Error("boom");
    });
    const next = chains.run([A], async () => "next");
    await expect(failing).rejects.toThrow("boom");
    expect(await next).toBe("next");
  });

  test("duplicate ids in one run are deduped", async () => {
    const chains = createSessionChains();
    expect(await chains.run([A, A], async () => 1)).toBe(1);
    expect(await chains.run([A], async () => 2)).toBe(2);
  });
});
