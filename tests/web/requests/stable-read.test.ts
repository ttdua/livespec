import { describe, expect, test } from "bun:test";
import { readStable } from "../../../apps/web/src/lib/features/requests/server/stable-read.ts";

/** Answers each version once, then the last one again. */
const versions = (...list: string[]) => {
  let next = 0;
  return async () => list[Math.min(next++, list.length - 1)] ?? "";
};

const reads = () => {
  let count = 0;
  return async () => ++count;
};

describe("content with the version it was read at", () => {
  test("a version that stays is read once", async () => {
    expect(await readStable(versions("a"), reads())).toEqual({ contentVersion: "a", value: 1 });
  });

  test("a version that moved is read again", async () => {
    expect(await readStable(versions("a", "b"), reads())).toEqual({
      contentVersion: "b",
      value: 2,
    });
  });

  test("a version that moves on all three reads fails", async () => {
    const read = reads();

    await expect(readStable(versions("a", "b", "c", "d", "e"), read)).rejects.toThrow(
      "the content changed on every read",
    );
    expect(await read()).toBe(4);
  });
});
