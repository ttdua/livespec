import { describe, expect, test } from "bun:test";
import { diffUpdate } from "../../src/domain/update-diff.ts";
import type { ParsedSkill } from "../../src/domain/values.ts";

const sk = (name: string, contentHash: string): ParsedSkill => ({
  name,
  description: "d",
  dir: name,
  files: [],
  contentHash,
});
const cur = (name: string, latestHash: string, orphaned = false) => ({
  name,
  latestHash,
  orphaned,
});

describe("diffUpdate", () => {
  test("classifies changed, unchanged, new and missing skills", () => {
    const d = diffUpdate(
      [cur("a", "1"), cur("b", "2"), cur("gone", "3")],
      [sk("a", "9"), sk("b", "2"), sk("new", "4")],
    );
    expect(d).toEqual({
      added: ["new"],
      updated: ["a"],
      unchanged: ["b"],
      orphaned: ["gone"],
      restored: [],
    });
  });

  test("an orphaned skill back unchanged is restored, not updated", () => {
    const d = diffUpdate([cur("b", "2", true)], [sk("b", "2")]);
    expect(d.restored).toEqual(["b"]);
    expect(d.updated).toEqual([]);
    expect(d.unchanged).toEqual([]);
  });

  test("an orphaned skill back changed is updated and restored", () => {
    const d = diffUpdate([cur("b", "2", true)], [sk("b", "5")]);
    expect(d.restored).toEqual(["b"]);
    expect(d.updated).toEqual(["b"]);
  });

  test("an already orphaned skill that stays missing is not reported again", () => {
    expect(diffUpdate([cur("b", "2", true)], []).orphaned).toEqual([]);
  });
});
