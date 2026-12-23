import { expect, test } from "bun:test";
import { retryDelay } from "../../../apps/web/src/lib/shared/domain/retry-delay.ts";

test("retries 3 times, after 1, 2 and 4 seconds", () => {
  expect([1, 2, 3, 4].map(retryDelay)).toEqual([1000, 2000, 4000, undefined]);
});
