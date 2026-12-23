import { describe, expect, test } from "bun:test";
import { mapBounded } from "../../src/services/pool.ts";

const tick = () => new Promise((r) => setTimeout(r, 1));

describe("mapBounded", () => {
  test("never exceeds the limit", async () => {
    let inFlight = 0;
    let peak = 0;
    await mapBounded([1, 2, 3, 4, 5, 6, 7], 3, async () => {
      peak = Math.max(peak, ++inFlight);
      await tick();
      inFlight--;
    });
    expect(peak).toBe(3);
  });

  test("keeps input order whatever the completion order", async () => {
    const out = await mapBounded([30, 1, 15, 2], 2, async (n) => {
      await new Promise((r) => setTimeout(r, n));
      return n * 2;
    });
    expect(out).toEqual([60, 2, 30, 4]);
  });

  test("empty input", async () => {
    let calls = 0;
    expect(await mapBounded([], 4, async () => ++calls)).toEqual([]);
    expect(calls).toBe(0);
  });

  test("limit larger than items", async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapBounded(["a", "b"], 10, async (s) => {
      peak = Math.max(peak, ++inFlight);
      await tick();
      inFlight--;
      return s.toUpperCase();
    });
    expect(out).toEqual(["A", "B"]);
    expect(peak).toBe(2);
  });
});
