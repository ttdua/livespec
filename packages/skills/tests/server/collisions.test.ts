import { describe, expect, test } from "bun:test";
import { collisionWarnings } from "../../src/server/collisions.ts";

const r = (name: string, outcome: "delivered" | "not-delivered") =>
  ({ name, path: null, outcome, reason: null }) as const;

describe("collisionWarnings", () => {
  test("warns once per delivered skill the agent owns", () => {
    const w = collisionWarnings(new Set(["tdd", "x"]), [
      r("tdd", "delivered"),
      r("a", "delivered"),
      r("x", "not-delivered"),
    ]);
    expect(w).toEqual([{ code: "skill-collision", skill: "tdd" }]);
  });

  test("no own skills, no warnings", () => {
    expect(collisionWarnings(new Set(), [r("a", "delivered")])).toEqual([]);
  });
});
