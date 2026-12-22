import { describe, expect, test } from "bun:test";
import { CommitGraph, type Tree } from "../../../../src/ports/git/parts/commit-graph.ts";

function counter() {
  let n = 0;
  return () => ++n;
}

const tree = (files: Record<string, string>): Tree => new Map(Object.entries(files));

function commit(parents: string[], files: Record<string, string> = {}) {
  return { tree: tree(files), parents, message: "m", trailers: [] };
}

describe("CommitGraph", () => {
  test("add returns c<counter> shas and get returns the commit", () => {
    const g = new CommitGraph(counter());
    const a = g.add(commit([], { f: "1" }));
    const b = g.add(commit([a], { f: "2" }));
    expect([a, b]).toEqual(["c1", "c2"]);
    expect(g.get(b)?.parents).toEqual([a]);
    expect(g.get(b)?.tree.get("f")).toBe("2");
    expect(g.get("c9")).toBeUndefined();
  });

  test("linear history: ancestry and merge base", () => {
    const g = new CommitGraph(counter());
    const a = g.add(commit([]));
    const b = g.add(commit([a]));
    const c = g.add(commit([b]));
    expect(g.isAncestor(a, c)).toBe(true);
    expect(g.isAncestor(c, a)).toBe(false);
    expect(g.isAncestor(b, b)).toBe(true);
    expect(g.mergeBase(a, c)).toBe(a);
    expect(g.mergeBase(c, b)).toBe(b);
  });

  test("diverged branches share their fork point as merge base", () => {
    const g = new CommitGraph(counter());
    const base = g.add(commit([]));
    const left = g.add(commit([base]));
    const right = g.add(commit([base]));
    expect(g.isAncestor(left, right)).toBe(false);
    expect(g.isAncestor(right, left)).toBe(false);
    expect(g.mergeBase(left, right)).toBe(base);
  });

  test("merge commit with two parents descends from both", () => {
    const g = new CommitGraph(counter());
    const base = g.add(commit([]));
    const left = g.add(commit([base]));
    const right = g.add(commit([base]));
    const merged = g.add(commit([left, right]));
    expect(g.isAncestor(left, merged)).toBe(true);
    expect(g.isAncestor(right, merged)).toBe(true);
    expect(g.mergeBase(merged, right)).toBe(right);
  });

  test("unrelated histories have no merge base", () => {
    const g = new CommitGraph(counter());
    expect(g.mergeBase(g.add(commit([])), g.add(commit([])))).toBeUndefined();
  });

  test("copyMissing copies the history of a head into another graph", () => {
    const from = new CommitGraph(counter());
    const a = from.add(commit([], { f: "1" }));
    const b = from.add(commit([a], { f: "2" }));
    const to = new CommitGraph(counter());
    to.copyMissing(from, b);
    expect(to.get(b)?.tree.get("f")).toBe("2");
    expect(to.isAncestor(a, b)).toBe(true);
  });
});
