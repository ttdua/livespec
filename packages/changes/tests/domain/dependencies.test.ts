import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { findCycle } from "../../src/domain/dependencies.ts";

const A = idOf("change", "A");
const B = idOf("change", "B");
const C = idOf("change", "C");

describe("findCycle", () => {
  test("names the cycle starting at the changed change", () => {
    const graph = new Map([
      [A, [B]],
      [B, [C]],
    ]);
    expect(findCycle(C, [A], graph)).toEqual([C, A, B]);
  });
  test("a self dependency is a cycle", () => {
    expect(findCycle(A, [A], new Map())).toEqual([A]);
  });
  test("an acyclic graph returns undefined", () => {
    expect(findCycle(A, [B, C], new Map([[B, [C]]]))).toBeUndefined();
  });
  test("a diamond is not a cycle", () => {
    const graph = new Map([
      [B, [C]],
      [A, [C]],
    ]);
    expect(findCycle(idOf("change", "D"), [A, B], graph)).toBeUndefined();
  });
});
