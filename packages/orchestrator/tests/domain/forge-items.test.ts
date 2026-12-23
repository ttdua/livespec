import { describe, expect, test } from "bun:test";
import type { Reference } from "@livespec/references";
import { forgeItemsOf } from "../../src/domain/forge-items.ts";

const ref = (kind: Reference["kind"], id: string, version = 1): Reference => ({
  kind,
  id,
  version,
});

describe("forgeItemsOf", () => {
  test("keeps the order of the chips", () => {
    expect(
      forgeItemsOf([ref("pull-request", "30"), ref("issue", "15"), ref("issue", "12")]),
    ).toEqual([
      { kind: "pull-request", number: 30 },
      { kind: "issue", number: 15 },
      { kind: "issue", number: 12 },
    ]);
  });

  test("drops a repeated chip, whatever its version", () => {
    expect(forgeItemsOf([ref("issue", "12"), ref("issue", "12", 2)])).toEqual([
      { kind: "issue", number: 12 },
    ]);
  });

  test("keeps issue 12 and pull request 12", () => {
    expect(forgeItemsOf([ref("issue", "12"), ref("pull-request", "12")])).toEqual([
      { kind: "issue", number: 12 },
      { kind: "pull-request", number: 12 },
    ]);
  });

  test("ignores ids that are not a positive integer", () => {
    expect(
      forgeItemsOf(["0", "x", "012", "-1", "1.5", "1234567890"].map((id) => ref("issue", id))),
    ).toEqual([]);
  });

  test("ignores other kinds", () => {
    expect(forgeItemsOf([ref("change", "12"), ref("request", "12")])).toEqual([]);
  });
});
