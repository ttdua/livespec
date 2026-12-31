import { describe, expect, test } from "bun:test";
import {
  briefingShown,
  registerRequestViews,
  requestView,
  type RequestKindView,
} from "../../../apps/web/src/lib/features/requests/request-views.ts";

describe("Registering a view", () => {
  const planGate: RequestKindView = { kind: "plan-gate" };

  test("a registered view is found by its kind", () => {
    registerRequestViews([planGate]);
    expect(requestView("plan-gate")).toBe(planGate);
  });

  test("the same entry again is accepted", () => {
    // The registration point re-evaluates on HMR and registers the same objects again.
    expect(() => registerRequestViews([planGate])).not.toThrow();
    expect(requestView("plan-gate")).toBe(planGate);
  });

  test("another entry for the kind throws and keeps the first", () => {
    expect(() => registerRequestViews([{ ...planGate }])).toThrow(
      "request view already registered: plan-gate",
    );
    expect(requestView("plan-gate")).toBe(planGate);
  });

  test("a kind without an entry has none", () => {
    expect(requestView("stuck")).toBeUndefined();
  });
});

describe("View that shows the briefing itself", () => {
  test("the frame leaves the briefing to such a view", () => {
    expect(briefingShown({ kind: "shaping-review", showsBriefing: true }, 1)).toBe(false);
  });

  test("any other request shows it when it has claims", () => {
    expect(briefingShown({ kind: "define-gate" }, 1)).toBe(true);
    expect(briefingShown(undefined, 1)).toBe(true);
    expect(briefingShown(undefined, 0)).toBe(false);
  });
});
