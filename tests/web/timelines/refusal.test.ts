import { expect, test } from "bun:test";
import { refusalOf } from "../../../apps/web/src/lib/features/timelines/domain.ts";

const FALLBACK = "The action could not be completed. Try again.";

test("a refusal shows the server's reason", () => {
  expect(refusalOf({ status: 409, body: { message: "the change is closed" } })).toBe(
    "the change is closed",
  );
  expect(refusalOf({ status: 404, body: { message: "change not found" } })).toBe(
    "change not found",
  );
});

test("any other failure shows a general reason", () => {
  for (const cause of [
    { status: 500, body: { message: "Internal Error" } },
    { status: 409, body: {} },
    { status: 409 },
    new TypeError("Failed to fetch"),
    undefined,
  ]) {
    expect(refusalOf(cause)).toBe(FALLBACK);
  }
});
