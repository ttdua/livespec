import { describe, expect, test } from "bun:test";
import { createSerialQueue } from "../../src/workspace/serial.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 2));

describe("createSerialQueue", () => {
  test("calls with the same key never overlap", async () => {
    const queue = createSerialQueue();
    let active = 0;
    let peak = 0;
    const job = async () => {
      active++;
      peak = Math.max(peak, active);
      await tick();
      active--;
    };
    await Promise.all([queue.run("k", job), queue.run("k", job), queue.run("k", job)]);
    expect(peak).toBe(1);
  });

  test("calls with different keys interleave", async () => {
    const queue = createSerialQueue();
    let active = 0;
    let peak = 0;
    const job = async () => {
      active++;
      peak = Math.max(peak, active);
      await tick();
      active--;
    };
    await Promise.all([queue.run("a", job), queue.run("b", job)]);
    expect(peak).toBe(2);
  });

  test("a failing call does not block the next", async () => {
    const queue = createSerialQueue();
    const first = queue.run("k", async () => {
      throw new Error("boom");
    });
    await expect(first).rejects.toThrow("boom");
    expect(await queue.run("k", async () => 1)).toBe(1);
  });
});
