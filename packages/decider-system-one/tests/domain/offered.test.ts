import { expect, test } from "bun:test";
import { offerableEfforts } from "../../src/domain/offered.ts";

test("drops max and keeps supported levels", () => {
  expect(offerableEfforts(["low", "high", "xhigh", "max"])).toEqual(["low", "high", "xhigh"]);
});

test("max alone gives none", () => {
  expect(offerableEfforts(["max"])).toEqual([]);
});

test("order is low, medium, high, xhigh", () => {
  expect(offerableEfforts(["xhigh", "medium", "low", "high"])).toEqual([
    "low",
    "medium",
    "high",
    "xhigh",
  ]);
});
