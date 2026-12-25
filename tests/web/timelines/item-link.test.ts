import { describe, expect, test } from "bun:test";
import { itemLink } from "../../../apps/web/src/lib/features/timelines/domain.ts";

describe("itemLink", () => {
  test("a change links to the Changes view with its dialog open", () => {
    expect(itemLink("p1", { kind: "change", id: "c1" })).toBe("/projects/p1?d=change:c1");
  });
  test("a Shaping links to the Shapings view with its dialog open", () => {
    expect(itemLink("p1", { kind: "shaping", id: "s1" })).toBe(
      "/projects/p1/shapings?d=shaping:s1",
    );
  });
});
