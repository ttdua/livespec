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
      expect(paths(r)).toEqual(["changes.0.base"]);
    });
    test("the same base twice", () => {
      const r = applyProposal(twoChanges(), [reviewed("rate-limit"), reviewed("rate-limit")]);
      expect(paths(r)).toEqual(["changes.1.base"]);
    });
    test("two changes that depend on each other", () => {
      const r = applyProposal(twoChanges(), [
        reviewed("rate-limit", { dependsOn: [{ proposed: 1 }] }),
        reviewed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
      ]);
      expect(paths(r)).toEqual(["changes.0.dependsOn", "changes.1.dependsOn"]);
    });
    test("a dependency on an existing change the brief does not name", () => {
      const r = applyProposal(twoChanges(), [
        reviewed("rate-limit", { dependsOn: [{ change: addLogin }] }),
        reviewed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
      ]);
      expect(paths(r)).toEqual(["changes.0.dependsOn.0"]);
    });
    test("no proposal at all", () => {
      expect(paths(applyProposal(twoChanges(), undefined))).toEqual(["changes"]);
      expect(paths(applyProposal(twoChanges(), []))).toEqual(["changes"]);
    });
  });

  test("a wrong number of entries is refused at changes", () => {
    expect(paths(applyProposal(twoChanges(), [reviewed("rate-limit")]))).toEqual(["changes"]);
  });

  test("an unknown key or a missing name is refused at its path", () => {
    const unknownKey = { ...reviewed("rate-limit"), extra: 1 };
    const missingName = { base: "per-ip-cap", priority: "normal", dependsOn: [{ proposed: 0 }] };
    expect(paths(applyProposal(twoChanges(), [unknownKey, reviewed("per-ip-cap")]))).toEqual([
      "changes.0.extra",
    ]);
    expect(paths(applyProposal(twoChanges(), [reviewed("rate-limit"), missingName]))).toEqual([
      "changes.1.name",
    ]);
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
