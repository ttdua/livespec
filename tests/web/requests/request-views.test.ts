import { describe, expect, test } from "bun:test";
import {
  briefingShown,
  registerRequestViews,
  requestView,
  type RequestKindView,
} from "../../../apps/web/src/lib/features/requests/request-views.ts";

describe("Registering a view", () => {
  const shipGate: RequestKindView = { kind: "ship-gate" };

  test("a registered view is found by its kind", () => {
    registerRequestViews([shipGate]);
    expect(requestView("ship-gate")).toBe(shipGate);
  });

  test("the same entry again is accepted", () => {
    // The registration point re-evaluates on HMR and registers the same objects again.
    expect(() => registerRequestViews([shipGate])).not.toThrow();
    expect(requestView("ship-gate")).toBe(shipGate);
  });

  test("another entry for the kind throws and keeps the first", () => {
    expect(() => registerRequestViews([{ ...shipGate }])).toThrow(
      "request view already registered: ship-gate",
    );
    expect(requestView("ship-gate")).toBe(shipGate);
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
