import { describe, expect, test } from "bun:test";
import { idOf, type ChangeId, type Result } from "@livespec/contracts";
import {
  applyProposal,
  proposalComments,
  proposedTarget,
  type ReviewedChange,
} from "../../src/domain/proposal.ts";
import type { Brief, InvalidBrief } from "../../src/domain/shaping.ts";
import { proposed } from "./testkit.ts";

const paths = (r: Result<unknown, InvalidBrief>): string[] =>
  r.ok ? [] : r.error.details.issues.map((i) => i.path);

const refusedWith = (r: Result<unknown, InvalidBrief>): string | undefined =>
  r.ok ? undefined : r.error.code;

const addLogin: ChangeId = idOf("change", "add-login");

const reviewed = (base: string, over: Partial<ReviewedChange> = {}): ReviewedChange => ({
  base,
  name: base,
  priority: "normal",
  dependsOn: [],
  ...over,
});

const twoChanges = (): Brief => ({
  decisions: [],
  changes: [proposed("rate-limit"), proposed("per-ip-cap", { dependsOn: [{ proposed: 0 }] })],
  amendments: [],
});

describe("applyProposal", () => {
  describe("Invalid edits", () => {
    test("a base name outside the pattern", () => {
      const r = applyProposal(twoChanges(), [
        reviewed("Rate Limit"),
        reviewed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
      ]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.0.base"]);
    });
    test("the same base twice", () => {
      const r = applyProposal(twoChanges(), [reviewed("rate-limit"), reviewed("rate-limit")]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.1.base"]);
    });
    test("two changes that depend on each other", () => {
      const r = applyProposal(twoChanges(), [
        reviewed("rate-limit", { dependsOn: [{ proposed: 1 }] }),
        reviewed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
      ]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.0.dependsOn", "changes.1.dependsOn"]);
    });
    test("a dependency on an existing change the brief does not name", () => {
      const r = applyProposal(twoChanges(), [
        reviewed("rate-limit", { dependsOn: [{ change: addLogin }] }),
        reviewed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
      ]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.0.dependsOn.0"]);
    });
    test("no proposal at all", () => {
      const undef = applyProposal(twoChanges(), undefined);
      const empty = applyProposal(twoChanges(), []);
      expect(refusedWith(undef)).toBe("invalid-brief");
      expect(paths(undef)).toEqual(["changes"]);
      expect(refusedWith(empty)).toBe("invalid-brief");
      expect(paths(empty)).toEqual(["changes"]);
    });
  });

  describe("Malformed proposal", () => {
    const valid = (): unknown[] => [
      reviewed("rate-limit"),
      reviewed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
    ];
    test("a wrong number of entries is refused at changes", () => {
      const r = applyProposal(twoChanges(), [reviewed("rate-limit")]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes"]);
    });
    test("a null proposal is refused at changes", () => {
      const r = applyProposal(twoChanges(), null);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes"]);
    });
    test("a non-array proposal is refused at changes", () => {
      const r = applyProposal(twoChanges(), { 0: reviewed("rate-limit") });
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes"]);
    });
    test("a non-object entry is refused at its index", () => {
      const r = applyProposal(twoChanges(), ["rate-limit", valid()[1]]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.0"]);
    });
    test("an unknown key is refused at its path", () => {
      const r = applyProposal(twoChanges(), [{ ...reviewed("rate-limit"), extra: 1 }, valid()[1]]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.0.extra"]);
    });
    test("a non-string name is refused at its path", () => {
      const r = applyProposal(twoChanges(), [{ ...reviewed("rate-limit"), name: 7 }, valid()[1]]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.0.name"]);
    });
    test("a blank name is refused at its path", () => {
      const r = applyProposal(twoChanges(), [reviewed("rate-limit", { name: " " }), valid()[1]]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.0.name"]);
    });
    test("a missing name is refused at its path", () => {
      const missingName = { base: "per-ip-cap", priority: "normal", dependsOn: [{ proposed: 0 }] };
      const r = applyProposal(twoChanges(), [reviewed("rate-limit"), missingName]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.1.name"]);
    });
    test("a missing dependsOn is refused, not read as no dependencies", () => {
      const missingDeps = { base: "per-ip-cap", name: "per-ip-cap", priority: "normal" };
      const r = applyProposal(twoChanges(), [reviewed("rate-limit"), missingDeps]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.1.dependsOn"]);
    });
    test("a self dependency is refused at its path", () => {
      const r = applyProposal(twoChanges(), [
        reviewed("rate-limit"),
        reviewed("per-ip-cap", { dependsOn: [{ proposed: 1 }] }),
      ]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.1.dependsOn"]);
    });
    test("an out-of-range index is refused at its path", () => {
      const r = applyProposal(twoChanges(), [
        reviewed("rate-limit"),
        reviewed("per-ip-cap", { dependsOn: [{ proposed: 5 }] }),
      ]);
      expect(refusedWith(r)).toBe("invalid-brief");
      expect(paths(r)).toEqual(["changes.1.dependsOn.0"]);
    });
  });

  test("a cycle over three changes names all three", () => {
    const brief: Brief = {
      decisions: [],
      changes: [proposed("a"), proposed("b"), proposed("c")],
      amendments: [],
    };
    const r = applyProposal(brief, [
      reviewed("a", { dependsOn: [{ proposed: 1 }] }),
      reviewed("b", { dependsOn: [{ proposed: 2 }] }),
      reviewed("c", { dependsOn: [{ proposed: 0 }] }),
    ]);
    expect(paths(r)).toEqual(["changes.0.dependsOn", "changes.1.dependsOn", "changes.2.dependsOn"]);
  });

  test("swapped base names are accepted and names come in brief order", () => {
    const brief: Brief = { decisions: [], changes: [proposed("a"), proposed("b")], amendments: [] };
    const r = applyProposal(brief, [reviewed("b"), reviewed("a")]);
    expect(r.ok && r.value.names).toEqual(["b", "a"]);
    expect(r.ok && r.value.brief.changes.map((c) => c.base)).toEqual(["b", "a"]);
  });

  test("a brief of amendments only needs no proposal", () => {
    const brief: Brief = {
      decisions: [],
      changes: [],
      amendments: [{ changeId: addLogin, note: "n", covers: [] }],
    };
    expect(applyProposal(brief, undefined)).toEqual({ ok: true, value: { brief, names: [] } });
  });

  test("unedited fields stay as in the brief", () => {
    const brief = twoChanges();
    const r = applyProposal(brief, [
      reviewed("request-limit", { name: "request-limit", priority: "high" }),
      reviewed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
    ]);
    const first = brief.changes[0];
    if (first === undefined) throw new Error("the brief holds no first change");
    expect(r.ok && r.value.brief.changes[0]).toEqual({
      ...first,
      base: "request-limit",
      priority: "high",
    });
    expect(r.ok && r.value.brief.changes[1]).toEqual(brief.changes[1]);
  });
});

describe("proposalComments", () => {
  const nameOf = () => "add-login";

  test("Edited fields as comments", () => {
    const brief = twoChanges();
    const edits = [
      reviewed("request-limit", { priority: "high" }),
      reviewed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
    ];
    expect(proposalComments(brief, edits, nameOf)).toEqual([
      { target: proposedTarget("rate-limit"), label: "rate-limit", text: "Name: request-limit" },
      { target: proposedTarget("rate-limit"), label: "rate-limit", text: "Priority: high" },
    ]);
  });

  test("dependencies are named and nothing is written for an empty list", () => {
    const brief: Brief = {
      decisions: [],
      changes: [proposed("rate-limit"), proposed("per-ip-cap", { dependsOn: [{ proposed: 0 }] })],
      amendments: [],
    };
    const edits = [
      reviewed("rate-limit", { dependsOn: [{ change: addLogin }] }),
      reviewed("per-ip-cap"),
    ];
    expect(proposalComments(brief, edits, nameOf).map((c) => c.text)).toEqual([
      "Depends on: add-login",
      "Depends on: nothing",
    ]);
  });

  test("equal values, also with dependencies in another order, give none", () => {
    const brief: Brief = {
      decisions: [],
      changes: [
        proposed("rate-limit"),
        proposed("per-ip-cap", {
          dependsOn: [{ proposed: 0 }, { change: addLogin }],
        }),
      ],
      amendments: [],
    };
    const edits = [
      reviewed("rate-limit"),
      reviewed("per-ip-cap", { dependsOn: [{ change: addLogin }, { proposed: 0 }] }),
    ];
    expect(proposalComments(brief, edits, nameOf)).toEqual([]);
  });
});
