import { describe, expect, test } from "bun:test";
import { viewIsStale } from "../../../apps/web/src/lib/features/specs/domain.ts";

describe("viewIsStale", () => {
  test("no live value yet is not stale", () => {
    expect(viewIsStale("a", undefined)).toBe(false);
  });

  test("a live value equal to the view's version is not stale", () => {
    expect(viewIsStale("a", "a")).toBe(false);
  });

  test("a write between the view read and the first live value is stale", () => {
    expect(viewIsStale("a", "b")).toBe(true);
  });

  test("after a project switch the new project's view and live value match", () => {
    // Project 1 had version "p1v"; the new project's view carries "p2v", so there is no refresh.
    expect(viewIsStale("p2v", "p2v")).toBe(false);
  });
});
