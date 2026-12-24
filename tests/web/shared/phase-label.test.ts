import { expect, test } from "bun:test";
import { phaseLabel } from "../../../apps/web/src/lib/shared/domain/phase-label.ts";

test("phaseLabel title-cases the id parts", () => {
  expect(phaseLabel("define")).toBe("Define");
  expect(phaseLabel("review-1")).toBe("Review 1");
  expect(phaseLabel("code_review")).toBe("Code Review");
  expect(phaseLabel("review--2")).toBe("Review 2");
  expect(phaseLabel("-")).toBe("-");
});
