import { describe, expect, test } from "bun:test";
import { dependencyGraph } from "../../../apps/web/src/lib/features/shaping-review/domain/dependency-graph.ts";
import { LOGIN, own } from "./briefs.ts";

const edit = (dependsOn: (typeof own)[number]["dependsOn"]) => ({
  base: "x",
  priority: "normal" as const,
  dependsOn,
});

const NAMES = ["a", "b", "c"];
const graph = (edits: Parameters<typeof dependencyGraph>[0]) =>
  dependencyGraph(
    edits,
    (i) => NAMES[i] ?? "",
    () => "add-login",
  ).map((level) => level.map(({ name, after }) => [name, after]));

describe("dependency graph", () => {
  test("levels follow the longest path", () => {
    const edits = [edit([{ proposed: 2 }, { proposed: 1 }]), edit([{ proposed: 2 }]), edit([])];
    expect(graph(edits)).toEqual([[["c", []]], [["b", ["c"]]], [["a", ["c", "b"]]]]);
  });

  test("an existing change comes before those that depend on it", () => {
    expect(graph([edit([{ change: LOGIN }]), edit([])])).toEqual([
      [
        ["add-login", []],
        ["b", []],
      ],
      [["a", ["add-login"]]],
    ]);
  });

  test("Graph follows the edits: nothing without a dependency", () => {
    expect(graph([edit([]), edit([])])).toEqual([]);
  });

  test("a cycle still lists every change once", () => {
    const names = graph([edit([{ proposed: 1 }]), edit([{ proposed: 0 }])]).flat();
    expect(
      names.map(([name]) => name).toSorted((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(["a", "b"]);
  });
});
