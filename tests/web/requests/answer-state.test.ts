import { describe, expect, test } from "bun:test";
import { isAnswerBlocked } from "../../../apps/web/src/lib/features/requests/domain.ts";

const free = { stale: false, viewVersion: "v", itemVersion: "v", sending: false };

describe("answer state", () => {
  test("a current view can be answered", () => {
    expect(isAnswerBlocked(free)).toBe(false);
  });

  test("blocked when stale", () => {
    expect(isAnswerBlocked({ ...free, stale: true })).toBe(true);
  });

  test("blocked while the view lags the item", () => {
    expect(isAnswerBlocked({ ...free, itemVersion: "w" })).toBe(true);
    expect(isAnswerBlocked({ ...free, itemVersion: "v#3" })).toBe(false);
  });

  test("blocked while sending", () => {
    expect(isAnswerBlocked({ ...free, sending: true })).toBe(true);
  });
});
