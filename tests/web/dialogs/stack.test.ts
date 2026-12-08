import { describe, expect, test } from "bun:test";
import {
  closeAbove,
  closeTop,
  openDialog,
  watchedRefs,
  type DialogStack,
} from "../../../apps/web/src/lib/features/dialogs/domain.ts";

const a = { kind: "fixture", id: "a" };
const b = { kind: "fixture", id: "b" };
const c = { kind: "fixture", id: "c" };

describe("dialog stack", () => {
  test("open pushes on top", () => {
    expect(openDialog([], a)).toEqual([a]);
    expect(openDialog([a], b)).toEqual([a, b]);
  });

  test("open of the current top is a no-op", () => {
    const stack: DialogStack = [a, b];
    expect(openDialog(stack, { ...b })).toBe(stack);
  });

  test("closeTop removes the last entry", () => {
    expect(closeTop([a, b])).toEqual([a]);
    expect(closeTop([])).toEqual([]);
  });

  test("closeAbove keeps entries up to the index", () => {
    expect(closeAbove([a, b, c], 0)).toEqual([a]);
    expect(closeAbove([a, b, c], -1)).toEqual([]);
  });
});

describe("watched refs", () => {
  test("distinct refs bottom to top", () => {
    expect(watchedRefs([a, b, a, c], 32)).toEqual([b, a, c]);
  });

  test("keeps the refs nearest the top when over the limit", () => {
    expect(watchedRefs([a, b, c], 2)).toEqual([b, c]);
    expect(watchedRefs([], 2)).toEqual([]);
  });
});
