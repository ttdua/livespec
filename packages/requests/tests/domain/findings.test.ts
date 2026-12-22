import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { gateFindingsRefusal, gateOrigin, gateReviewQuery } from "../../src/domain/findings.ts";
import type { ReviewFinding } from "../../src/domain/request.ts";

const open: ReviewFinding = { id: "f1", title: "a", severity: "minor", open: true };
const done: ReviewFinding = {
  id: "f2",
  title: "b",
  severity: "minor",
  disposition: "fixed",
  open: false,
};

describe("gateFindingsRefusal", () => {
  test("define lists only open findings", () => {
    const e = gateFindingsRefusal("define-gate", { ran: true, findings: [open, done] });
    expect(e?.code).toBe("open-findings");
    expect(e?.details).toEqual({ findings: [open] });
  });
  test("a review that did not run never blocks", () => {
    expect(gateFindingsRefusal("define-gate", { ran: false, findings: [open] })).toBeUndefined();
  });
  test("plan with an open finding is refused", () => {
    expect(gateFindingsRefusal("plan-gate", { ran: true, findings: [open] })?.code).toBe(
      "open-findings",
    );
  });
  test("other kinds are not checked", () => {
    expect(gateFindingsRefusal("question", { ran: true, findings: [open] })).toBeUndefined();
    expect(gateFindingsRefusal("ship-gate", { ran: true, findings: [open] })).toBeUndefined();
  });
});

describe("gateReviewQuery", () => {
  const origin = { phaseId: "define", iteration: 2 };
  const subject = { kind: "change", changeId: idOf("change", "c1") } as const;
  test("a Define gate of a change queries the spec review", () => {
    expect(gateReviewQuery({ kind: "define-gate", subject, origin })).toEqual({
      changeId: idOf("change", "c1"),
      phaseId: "define",
      iteration: 2,
      review: "spec",
    });
  });
  test("a ship gate has an origin but no review", () => {
    expect(gateOrigin({ kind: "ship-gate", subject, origin })).toBeDefined();
    expect(gateReviewQuery({ kind: "ship-gate", subject, origin })).toBeUndefined();
  });
  test("a question or a shaping gate has neither", () => {
    expect(gateOrigin({ kind: "question", subject, origin })).toBeUndefined();
    const shaping = { kind: "shaping", shapingId: idOf("shaping", "s1") } as const;
    expect(gateOrigin({ kind: "define-gate", subject: shaping, origin })).toBeUndefined();
  });
  test("a gate without iteration has none", () => {
    expect(
      gateOrigin({ kind: "define-gate", subject, origin: { phaseId: "define" } }),
    ).toBeUndefined();
  });
});
