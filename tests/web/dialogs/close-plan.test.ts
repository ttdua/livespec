import { describe, expect, test } from "bun:test";
import { planClose } from "../../../apps/web/src/lib/features/dialogs/domain.ts";

describe("planClose", () => {
  test("goes back when the entries were pushed in this tab", () => {
    expect(planClose(3, 1, 2)).toEqual({ kind: "back", steps: 1 });
  });

  test("replaces when more entries close than were pushed", () => {
    expect(planClose(3, -1, 2)).toEqual({ kind: "replace" });
    expect(planClose(2, 0, 0)).toEqual({ kind: "replace" });
  });

  test("does nothing when nothing is above the index", () => {
    expect(planClose(2, 1, 0)).toEqual({ kind: "none" });
  });
});
