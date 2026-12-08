import { describe, expect, test } from "bun:test";
import {
  closeAbove,
  closeTop,
  openDialog,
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
