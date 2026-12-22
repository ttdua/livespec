import { describe, expect, test } from "bun:test";
import type { Tree } from "../../../../src/ports/git/parts/commit-graph.ts";
import { mergeTrees } from "../../../../src/ports/git/parts/merge-trees.ts";

type Files = Record<string, string>;
const tree = (files: Files): Tree => new Map(Object.entries(files));
const plain = (t: Tree): Files => Object.fromEntries(t);

type Expected = { tree: Files } | { conflicts: string[] };

const cases: { name: string; base: Files; ours: Files; theirs: Files; expected: Expected }[] = [
  {
    name: "unchanged on both sides keeps the base",
    base: { a: "1" },
    ours: { a: "1" },
    theirs: { a: "1" },
    expected: { tree: { a: "1" } },
  },
  {
    name: "changed only by theirs takes theirs",
    base: { a: "1" },
    ours: { a: "1" },
    theirs: { a: "2" },
    expected: { tree: { a: "2" } },
  },
  {
    name: "changed only by ours keeps ours",
    base: { a: "1" },
    ours: { a: "2" },
    theirs: { a: "1" },
    expected: { tree: { a: "2" } },
  },
  {
    name: "different new files on each side are both kept",
    base: {},
    ours: { a: "A" },
    theirs: { b: "B" },
    expected: { tree: { a: "A", b: "B" } },
  },
  {
    name: "same change on both sides is taken",
    base: { a: "1" },
    ours: { a: "2" },
    theirs: { a: "2" },
    expected: { tree: { a: "2" } },
  },
  {
    name: "deleted by theirs, untouched by ours is deleted",
    base: { a: "1", b: "1" },
    ours: { a: "1", b: "1" },
    theirs: { b: "1" },
    expected: { tree: { b: "1" } },
  },
  {
    name: "different changes conflict",
    base: { a: "1" },
    ours: { a: "2" },
    theirs: { a: "3" },
    expected: { conflicts: ["a"] },
  },
  {
    name: "different additions of the same path conflict",
    base: {},
    ours: { a: "x" },
    theirs: { a: "y" },
    expected: { conflicts: ["a"] },
  },
  {
    name: "delete versus modify conflicts",
    base: { a: "1" },
    ours: {},
    theirs: { a: "2" },
    expected: { conflicts: ["a"] },
  },
  {
    name: "conflicts are listed sorted",
    base: { b: "1", a: "1" },
    ours: { b: "2", a: "2" },
    theirs: { b: "3", a: "3" },
    expected: { conflicts: ["a", "b"] },
  },
];

describe("mergeTrees", () => {
  for (const c of cases) {
    test(c.name, () => {
      const result = mergeTrees(tree(c.base), tree(c.ours), tree(c.theirs));
      const actual: Expected =
        "tree" in result ? { tree: plain(result.tree) } : { conflicts: result.conflicts };
      expect(actual).toEqual(c.expected);
    });
  }
});
