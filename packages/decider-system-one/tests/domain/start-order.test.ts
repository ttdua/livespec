import { expect, test } from "bun:test";
import type { DeciderEntry } from "../../src/domain/entry.ts";
import { startOrder } from "../../src/domain/start-order.ts";
import { defined } from "../testing/defined.ts";

function entry(id: string, position: number, enabled = true): DeciderEntry {
  return {
    id,
    url: "https://decider.example.test/v1",
    model: "model-a",
    keyEnv: "DECIDER_KEY",
    timeoutMs: 1000,
    enabled,
    position,
  };
}

const abc = [entry("A", 0), entry("B", 1), entry("C", 2)];
const noRandom = () => 0;
const ids = (order: readonly DeciderEntry[]) => order.map((e) => e.id);

test("ordered always starts at the first enabled entry", () => {
  for (let i = 0; i < 3; i++) {
    const { order, startId } = startOrder(abc, "ordered", "B", noRandom);
    expect(ids(order)).toEqual(["A", "B", "C"]);
    expect(startId).toBe("A");
  }
});

test("round-robin over A, B, C gives A, B, C then A", () => {
  let last: string | undefined;
  const starts: string[] = [];
  for (let i = 0; i < 4; i++) {
    const result = startOrder(abc, "round-robin", last, noRandom);
    starts.push(defined(result.startId));
    last = result.startId;
  }
  expect(starts).toEqual(["A", "B", "C", "A"]);
});

test("round-robin wraps the order and asks each entry once", () => {
  const { order } = startOrder(abc, "round-robin", "B", noRandom);
  expect(ids(order)).toEqual(["C", "A", "B"]);
});

test("random starts at the index the source returns, then the next", () => {
  const source = [1, 2];
  const random = () => defined(source.shift());
  expect(startOrder(abc, "random", undefined, random).startId).toBe("B");
  expect(startOrder(abc, "random", undefined, random).startId).toBe("C");
});

test("random passes the number of enabled entries to the source", () => {
  const sizes: number[] = [];
  startOrder([entry("A", 0), entry("B", 1, false), entry("C", 2)], "random", undefined, (n) => {
    sizes.push(n);
    return 0;
  });
  expect(sizes).toEqual([2]);
});

test("a start B wraps to B, C, A", () => {
  const { order, startId } = startOrder(abc, "round-robin", "A", noRandom);
  expect(startId).toBe("B");
  expect(ids(order)).toEqual(["B", "C", "A"]);
});

test("disabled entries are skipped and never ordered", () => {
  const entries = [entry("A", 0), entry("B", 1, false), entry("C", 2)];
  const { order } = startOrder(entries, "ordered", undefined, noRandom);
  expect(ids(order)).toEqual(["A", "C"]);
});

test("a disabled last start falls back to the first enabled entry", () => {
  const entries = [entry("A", 0), entry("B", 1, false), entry("C", 2)];
  const { order, startId } = startOrder(entries, "round-robin", "B", noRandom);
  expect(startId).toBe("A");
  expect(ids(order)).toEqual(["A", "C"]);
});

test("a removed last start falls back to the first enabled entry", () => {
  const entries = [entry("A", 0), entry("C", 2)];
  const { order, startId } = startOrder(entries, "round-robin", "B", noRandom);
  expect(startId).toBe("A");
  expect(ids(order)).toEqual(["A", "C"]);
});

test("an edit that reorders entries follows the new positions", () => {
  const reordered = [entry("A", 1), entry("B", 2), entry("C", 0)];
  const { order, startId } = startOrder(reordered, "round-robin", "A", noRandom);
  expect(startId).toBe("B");
  expect(ids(order)).toEqual(["B", "C", "A"]);
});

test("no enabled entry gives an empty order and no start", () => {
  const { order, startId } = startOrder([entry("A", 0, false)], "round-robin", "A", noRandom);
  expect(order).toEqual([]);
  expect(startId).toBeUndefined();
});
