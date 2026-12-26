import { describe, expect, test } from "bun:test";
import { isAnswerOutdated } from "../../../apps/web/src/lib/features/requests/domain.ts";

const free = { stale: false, viewVersion: "v", itemVersion: "v" };

describe("outdated answer", () => {
  test("a current view is not outdated", () => {
    expect(isAnswerOutdated(free)).toBe(false);
  });

  test("outdated when stale", () => {
    expect(isAnswerOutdated({ ...free, stale: true })).toBe(true);
  });

  test("outdated while the view lags the item", () => {
    expect(isAnswerOutdated({ ...free, itemVersion: "w" })).toBe(true);
    expect(isAnswerOutdated({ ...free, itemVersion: "v#3" })).toBe(false);
  });
});
