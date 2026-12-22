import { describe, expect, test } from "bun:test";
import type { Tree } from "../../../../src/ports/git/parts/commit-graph.ts";
import { WorkingTree } from "../../../../src/ports/git/parts/working-tree.ts";

const tree = (files: Record<string, string>): Tree => new Map(Object.entries(files));
const HEAD = tree({ "a.txt": "a", "b.txt": "b" });

function checkout(): WorkingTree {
  return new WorkingTree("main", "c1", HEAD);
}

describe("WorkingTree", () => {
  test("fresh checkout has no changes", () => {
    expect(checkout().status(HEAD, [])).toEqual([]);
  });

  test("added, modified and deleted paths are listed sorted", () => {
    const wt = checkout();
    wt.files.set("z.txt", "new");
    wt.files.set("b.txt", "changed");
    wt.files.delete("a.txt");
    expect(wt.status(HEAD, [])).toEqual(["a.txt", "b.txt", "z.txt"]);
  });

  test("paths under an excluded prefix are ignored", () => {
    const wt = checkout();
    wt.files.set(".pi/skills/x/SKILL.md", "x");
    wt.files.set("c.txt", "c");
    expect(wt.status(HEAD, [".pi/skills/"])).toEqual(["c.txt"]);
  });

  test("an exact excluded path is ignored", () => {
    const wt = checkout();
    wt.files.set("local.env", "x");
    expect(wt.status(HEAD, ["local.env"])).toEqual([]);
  });

  test("reset replaces the files with the tree", () => {
    const wt = checkout();
    wt.files.set("c.txt", "c");
    const next = tree({ "d.txt": "d" });
    wt.reset(next);
    expect(wt.status(next, [])).toEqual([]);
    expect(wt.files.get("c.txt")).toBeUndefined();
  });

  test("files do not alias the tree they were built from", () => {
    const source = new Map([["a.txt", "a"]]);
    const wt = new WorkingTree("main", "c1", source);
    wt.files.set("a.txt", "changed");
    expect(source.get("a.txt")).toBe("a");
  });
});
