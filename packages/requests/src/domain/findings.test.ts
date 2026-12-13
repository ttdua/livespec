import { describe, expect, test } from "bun:test";
import { gateFindingsRefusal } from "./findings.ts";
import type { ReviewFinding } from "./request.ts";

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
