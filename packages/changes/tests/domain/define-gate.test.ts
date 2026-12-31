import { describe, expect, test } from "bun:test";
import type { ChangeDocument } from "../../src/domain/change.ts";
import {
  defineGateContentRefusal,
  defineGateRefusal,
  type DefineGateFacts,
} from "../../src/domain/define-gate.ts";
import { NOW, cid, startedAt } from "./testkit.ts";

const document = (fields: Partial<ChangeDocument> = {}): ChangeDocument => ({
  changeId: cid("c1"),
  version: 1,
  updatedAt: NOW,
  ...fields,
});

const ready: DefineGateFacts = {
  gateApproved: false,
  gate: "human",
  hasDelta: true,
  document: document({ problem: "Burst traffic", scope: "Per-IP cap" }),
  docIssues: [],
};

const refusal = (over: Partial<DefineGateFacts>) =>
  defineGateRefusal(startedAt("define"), { ...ready, ...over });

describe("Define gate conditions", () => {
  test("No spec delta", () => {
    expect(refusal({ hasDelta: false })?.code).toBe("no-spec-delta");
  });

  test("Incomplete document", () => {
    const refused = refusal({ document: document({ design: "A sliding window" }) });
    expect(refused?.code).toBe("document-incomplete");
    expect(refused?.details).toEqual({ missing: ["problem", "scope"] });
  });

  test("Invalid docs", () => {
    const refused = refusal({
      docIssues: [
        { subject: "doc-1", message: "has no scenario" },
        { subject: "doc-2", message: "is already defined" },
      ],
    });
    expect(refused?.code).toBe("invalid-docs");
    expect(refused?.details).toEqual({
      issues: [
        { path: "doc-1", message: "has no scenario" },
        { path: "doc-2", message: "is already defined" },
      ],
    });
  });

  test("Gate can be requested", () => {
    expect(refusal({})).toBeUndefined();
  });

  test("A phase whose gate is self has no gate", () => {
    expect(refusal({ gate: "self", hasDelta: false })?.code).toBe("no-gate");
    expect(refusal({ gate: "escalating" })).toBeUndefined();
  });

  test("Content of a paused change", () => {
    expect(defineGateContentRefusal(ready)).toBeUndefined();
    expect(defineGateContentRefusal({ ...ready, hasDelta: false })?.code).toBe("no-spec-delta");
    const paused = startedAt("define", { state: { paused: true } });
    expect(defineGateRefusal(paused, ready)?.code).toBe("change-paused");
  });

  test("The authoring refusals come first", () => {
    expect(refusal({ gateApproved: true, gate: "self" })?.code).toBe("gate-approved");
  });
});
