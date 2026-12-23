import { describe, expect, test } from "bun:test";
import { firstReadsSettled } from "../../../apps/web/src/lib/features/timelines/domain.ts";

const loading = { ready: false, error: undefined };
const arrived = { ready: true, error: undefined };
const failed = { ready: false, error: new Error("unavailable") };

describe("firstReadsSettled", () => {
  test("waits until every first read has arrived", () => {
    expect(firstReadsSettled([arrived, loading])).toBe(false);
    expect(firstReadsSettled([arrived, arrived])).toBe(true);
  });

  test("a failed read settles as an arrived one does", () => {
    expect(firstReadsSettled([arrived, failed])).toBe(true);
    expect(firstReadsSettled([failed, loading])).toBe(false);
  });

  test("a dialog without reads waits for nothing", () => {
    expect(firstReadsSettled([])).toBe(true);
  });
});
