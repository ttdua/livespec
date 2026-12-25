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
});
