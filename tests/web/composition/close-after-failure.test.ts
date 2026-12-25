import { describe, expect, test } from "bun:test";
import { closeAfterFailure } from "../../../apps/web/src/lib/server/composition/close-after-failure.ts";

describe("closeAfterFailure", () => {
  test("runs every step and reports the failed ones", async () => {
    const order: string[] = [];
    const lines: string[] = [];
    await closeAfterFailure(
      (line) => lines.push(line),
      [
        {
          name: "a",
          run: async () => {
            await Bun.sleep(1);
            order.push("a");
            throw new Error("a broke");
          },
        },
        {
          name: "b",
          run: () => {
            order.push("b");
            throw new Error("b broke");
          },
        },
        { name: "c", run: () => order.push("c") },
      ],
    );
    expect(order).toEqual(["a", "b", "c"]);
    expect(lines).toEqual([
      "livespec: clean-up failed: a: a broke",
      "livespec: clean-up failed: b: b broke",
    ]);
  });

  test("names every cause inside nested aggregate errors on one line", async () => {
    const lines: string[] = [];
    const child = new AggregateError([new Error("x broke"), "y broke"], "child failed");
    await closeAfterFailure(
      (line) => lines.push(line),
      [
        {
          name: "a",
          run: () =>
            Promise.reject(new AggregateError([child, new Error("z broke")], "scope failed")),
        },
      ],
    );
    expect(lines).toEqual([
      "livespec: clean-up failed: a: scope failed: child failed: x broke; y broke; z broke",
    ]);
  });

  test("replaces line breaks inside messages by a space", async () => {
    const lines: string[] = [];
    await closeAfterFailure(
      (line) => lines.push(line),
      [
        {
          name: "a",
          run: () => {
            throw new AggregateError([new Error("one\ntwo\r\nthree")], "scope\nfailed");
          },
        },
      ],
    );
    expect(lines).toEqual(["livespec: clean-up failed: a: scope failed: one two three"]);
  });
});
