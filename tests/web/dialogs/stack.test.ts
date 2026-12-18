import { describe, expect, test } from "bun:test";
import {
  closeAbove,
  closeTop,
  openDialog,
  openOrReturn,
  chunkRefs,
  watchArgs,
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

describe("chunkRefs", () => {
  const refs = (n: number) =>
    Array.from({ length: n }, (_, k) => ({ kind: "fixture", id: `r${k}` }));
  const sizes = (n: number) => chunkRefs(refs(n), 32).map((chunk) => chunk.length);

  test("splits bottom to top into chunks of at most the size", () => {
    expect(sizes(0)).toEqual([]);
    expect(sizes(1)).toEqual([1]);
    expect(sizes(32)).toEqual([32]);
    expect(sizes(33)).toEqual([32, 1]);
    expect(sizes(65)).toEqual([32, 32, 1]);
  });

  test("keeps every ref in stack order", () => {
    expect(chunkRefs(refs(65), 32).flat()).toEqual(refs(65));
  });

  test("watches a repeated ref once, where it first appears", () => {
    expect(chunkRefs([a, b, a, c], 2)).toEqual([[a, b], [c]]);
  });
});

describe("openOrReturn", () => {
  test("Return closes the dialogs above", () => {
    expect(openOrReturn([a, b, c], a)).toEqual({ kind: "close-above", index: 0 });
  });

  test("Not in the stack opens on top", () => {
    expect(openOrReturn([a], b)).toEqual({ kind: "open", stack: [a, b] });
  });

  test("top is a no-op", () => {
    expect(openOrReturn([a, b], { ...b })).toEqual({ kind: "none" });
  });

  test("openOrReturn picks the highest match", () => {
    const chat = { kind: "chat", id: "p" };
    expect(openOrReturn([chat, a, { ...chat }, b], chat)).toEqual({
      kind: "close-above",
      index: 2,
    });
  });
});

describe("watchArgs", () => {
  test("one slot per chunk, numbered under the tab, with the generation", () => {
    const refs = Array.from({ length: 33 }, (_, k) => ({ kind: "fixture", id: `r${k}` }));
    expect(watchArgs("t1", 4, refs).map(({ slot, gen, refs: r }) => [slot, gen, r.length])).toEqual(
      [
        ["t1/0", 4, 32],
        ["t1/1", 4, 1],
      ],
    );
    expect(watchArgs("t1", 5, [])).toEqual([]);
  });

  test("slots the previous stack used and this one does not come back empty", () => {
    const refs = [{ kind: "fixture", id: "a" }];
    expect(watchArgs("t", 6, [], 1)).toEqual([{ slot: "t/0", gen: 6, refs: [] }]);
    const out = watchArgs("t", 7, refs, 2);
    expect(out.map((w) => [w.slot, w.refs.length])).toEqual([
      ["t/0", 1],
      ["t/1", 0],
    ]);
  });
});
