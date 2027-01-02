import { describe, expect, test } from "bun:test";
import { runWords } from "../../../apps/web/src/lib/features/plan-gate/domain/words.ts";

describe("the base run in words", () => {
  test("Run that did not end red: each is named in words, the last four are problems", () => {
    const words = [
      runWords({ state: "red", output: "" }),
      runWords({ state: "green", output: "" }),
      runWords({ state: "cannot-run", reason: "timeout", output: "" }),
      runWords({ state: "running", output: "" }),
      runWords({ state: "missing", output: "" }),
    ];

    expect(words).toEqual([
      { text: "Red on the base", problem: false },
      { text: "Green on the base: it already passes", problem: true },
      { text: "Could not run on the base (timeout)", problem: true },
      { text: "Still running on the base", problem: true },
      { text: "Not run on the base", problem: true },
    ]);
  });
});
