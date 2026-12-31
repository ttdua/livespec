import { describe, expect, test } from "bun:test";
import {
  fittingEdits,
  namesKey,
  reportOf,
  seededNames,
  withDependency,
  withName,
  withPriority,
} from "../../../apps/web/src/lib/features/shaping-review/domain/proposal-edits.ts";
import { brief, LOGIN, noChange, own, proposed } from "./briefs.ts";

const nameOf = () => "add-login";

const report = (edits: typeof own, names: readonly string[] | undefined, namesFailed = false) =>
  reportOf({ brief, edits, names, namesFailed, nameOf });

const renamed = [{ ...own[0]!, base: "request-limit" }, own[1]!];

describe("proposal edits", () => {
  test("stored edits that fit the brief are kept", () => {
    const edits = [renamed[0]!, { ...own[1]!, dependsOn: [{ change: LOGIN }] }];
    expect(fittingEdits(brief, edits)).toEqual(edits);
  });

  test("stored edits that do not fit the brief are dropped", () => {
    for (const stored of [
      undefined,
      "edits",
      [own[0]],
      [own[0], { base: "b" }],
      [own[0], { ...own[1], priority: "soon" }],
      [own[0], { ...own[1], dependsOn: [{ proposed: 2 }] }],
      [own[0], { ...own[1], dependsOn: [{ proposed: 1 }] }],
      [own[0], { ...own[1], dependsOn: [{ change: "change_unnamed" }] }],
    ]) {
      expect(fittingEdits(brief, stored), JSON.stringify(stored)).toEqual(own);
    }
  });

  test("Rename and approve: the approval carries the edits with the shown names", () => {
    const { approval } = report(renamed, ["request-limit", "per-ip-cap"]);
    expect(approval?.blocked).toBeUndefined();
    expect(approval?.hint).toBeUndefined();
    expect(JSON.parse(approval?.proposal ?? "")).toEqual([
      { ...renamed[0], name: "request-limit" },
      { ...renamed[1], name: "per-ip-cap" },
    ]);
  });

  test("an approval waits for the names", () => {
    expect(report(own, undefined).approval).toEqual({ blocked: "Reading the final names…" });
    expect(report(own, undefined, true).approval).toEqual({
      blocked: "The final names could not be read.",
    });
  });

  test("Edits with Request changes", () => {
    expect(report(renamed, undefined).changesComments).toEqual([
      { target: "proposed/rate-limit", label: "rate-limit", text: "Name: request-limit" },
    ]);
    expect(report(own, ["rate-limit", "per-ip-cap"]).changesComments).toEqual([]);
  });

  test("an invalid edit stops the approval and is not sent as a comment", () => {
    const edits = [{ ...own[0]!, base: "Rate Limit", priority: "high" as const }, own[1]!];
    const { approval, changesComments } = report(edits, ["x", "y"]);
    expect(approval).toEqual({ blocked: "Correct the proposed changes before approving." });
    expect(changesComments?.map((c) => c.text)).toEqual(["Priority: high"]);
  });

  test("Brief without a change", () => {
    const { approval } = reportOf({
      brief: noChange,
      edits: [],
      names: [],
      namesFailed: false,
      nameOf,
    });
    expect(approval).toEqual({
      hint: "No change receives your notes. They stay on this review.",
    });
  });
});

describe("changing edits", () => {
  test("one field of one change at a time", () => {
    expect(withName(own, 0, "a")[0]).toEqual({ ...own[0]!, base: "a" });
    expect(withPriority(own, 1, "high")[1]).toEqual({ ...own[1]!, priority: "high" });
    expect(withPriority(own, 1, "soon")).toEqual(own);
  });

  test("Graph follows the edits: a dependency is added and removed", () => {
    expect(withDependency(own, 1, { proposed: 0 }, false)[1]?.dependsOn).toEqual([]);
    const added = withDependency(own, 1, { change: LOGIN }, true);
    expect(added[1]?.dependsOn).toEqual([{ proposed: 0 }, { change: LOGIN }]);
  });

  test("names read with the content serve its own values until a refusal", () => {
    const seed = ["rate-limit", "per-ip-cap"];
    const at = { brief, edits: own, seed, refusals: 0 };
    expect(seededNames(at)).toEqual(seed);
    expect(seededNames({ ...at, refusals: 1 })).toBeUndefined();
    expect(seededNames({ ...at, edits: withName(own, 0, "a") })).toBeUndefined();
    expect(seededNames({ ...at, edits: withPriority(own, 0, "high") })).toEqual(seed);
  });

  test("the names are asked again for a new name, dependency or refusal, not a priority", () => {
    const key = namesKey(own, 0);
    expect(namesKey(withPriority(own, 0, "high"), 0)).toBe(key);
    expect(namesKey(withName(own, 0, "a"), 0)).not.toBe(key);
    expect(namesKey(withDependency(own, 1, { proposed: 0 }, false), 0)).not.toBe(key);
    expect(namesKey(own, 1)).not.toBe(key);
  });
});

describe("comments of Request changes", () => {
  test("reverting one value does not leave a clash with another", () => {
    const edits = [
      { ...own[0]!, base: "Rate Limit" },
      { ...own[1]!, base: "rate-limit", priority: "high" as const },
    ];
    expect(report(edits, undefined).changesComments?.map((c) => c.text)).toEqual([
      "Priority: high",
    ]);
  });

  test("reverting a dependency does not leave a cycle", () => {
    const edits = [
      { ...own[0]!, dependsOn: [{ proposed: 1 }] },
      { ...own[1]!, dependsOn: [{ proposed: 0 }, { change: LOGIN }] },
    ];
    expect(report(edits, undefined).changesComments).toEqual([]);
  });
});

test("reverting a cycle does not close another one with a valid edit", () => {
  const three = { ...brief, changes: [proposed("a"), proposed("b"), proposed("c")] };
  const chained = { ...three, changes: [proposed("a", { dependsOn: [{ proposed: 1 }] })] };
  chained.changes.push(proposed("b"), proposed("c"));
  const edit = (base: string, on: number) => ({
    base,
    priority: "normal" as const,
    dependsOn: [{ proposed: on }],
  });
  // a and c form a cycle; a's own dependency on b then closes one with b's valid edit.
  const edits = [edit("a", 2), edit("b", 0), edit("c", 0)];
  const { changesComments } = reportOf({
    brief: chained,
    edits,
    names: undefined,
    namesFailed: false,
    nameOf,
  });
  expect(changesComments).toEqual([]);
});
