import { describe, expect, test } from "bun:test";
import { offeredTiersFor } from "./offered-tiers.ts";

describe("offeredTiersFor", () => {
  test("frontier is offered only when allowed", () => {
    expect(offeredTiersFor(false)).toEqual(["basic", "broad", "deep"]);
    expect(offeredTiersFor(true)).toEqual(["basic", "broad", "deep", "frontier"]);
  });
});
