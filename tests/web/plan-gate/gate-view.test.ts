import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  planGateView,
  type PlanSources,
} from "../../../apps/web/src/lib/features/plan-gate/domain/gate-view.ts";
import { changeId, names, storedUnit } from "./plans.ts";

const asked = new Date("2026-03-01T10:00:00Z");
const answeredAt = new Date("2026-03-01T11:00:00Z");
const PLAN_ID = "unit-plan:per-ip-cap";
const at = { version: "v", contentVersion: "c" };

const evidence = (status: "current" | "changed") => [
  { reference: { kind: "document" as const, id: PLAN_ID, version: 1 }, status },
];

const answered = {
  stage: "answered" as const,
  answer: {
    optionId: "approve",
    notes: "",
    comments: [],
    at: answeredAt,
    actor: "user" as const,
  },
};

const sources = (over: {
  state?: PlanSources["request"]["state"];
  status?: "current" | "changed";
  revisedAt?: Date;
}): PlanSources => ({
  request: {
    id: idOf("request", "rq"),
    projectId: idOf("project", "p"),
    state: over.state ?? { stage: "open", awaitingRevision: false },
    evidence: evidence(over.status ?? "current"),
  },
  units: {
    plan: {
      changeId,
      projectId: idOf("project", "p"),
      changeName: "per-ip-cap",
      version: 1,
      revision: 1,
      revisedAt: over.revisedAt ?? asked,
    },
    budget: 3,
    units: [storedUnit("api")],
    coverage: [],
    gaps: [],
  },
  planId: PLAN_ID,
  issues: [],
  reasons: [],
  names,
  hasDelta: true,
});

describe("plan gate that moved on", () => {
  test("Plan written after the question", () => {
    const view = planGateView(sources({ status: "changed" }), at);

    expect([view.changedSince, view.closed]).toEqual(["asked", false]);
    expect(view.units.map(({ name }) => name)).toEqual(["api"]);
  });

  test("Approved with edits", () => {
    const view = planGateView(
      sources({ state: answered, status: "changed", revisedAt: answeredAt }),
      at,
    );

    expect([view.changedSince, view.closed]).toEqual([null, true]);
  });

  test("Amended after the approval", () => {
    const later = new Date(answeredAt.getTime() + 1);

    const view = planGateView(sources({ state: answered, revisedAt: later }), at);

    expect(view.changedSince).toBe("answered");
  });

  test("Plan written after the question: also when the gate was withdrawn", () => {
    const state = { stage: "withdrawn" as const, at: answeredAt, reason: "plan left" };
    const later = new Date(answeredAt.getTime() + 1);

    const view = planGateView(sources({ state, status: "changed", revisedAt: later }), at);

    expect([view.changedSince, view.closed]).toEqual(["asked", true]);
  });

  test("a withdrawn gate whose plan is unchanged says nothing", () => {
    const state = { stage: "withdrawn" as const, at: answeredAt, reason: "plan left" };

    const view = planGateView(sources({ state }), at);

    expect([view.changedSince, view.closed]).toEqual([null, true]);
  });

  test("an unchanged open gate says nothing", () => {
    expect(planGateView(sources({}), at)).toMatchObject({
      requestId: "rq",
      projectId: "p",
      ...at,
      changedSince: null,
      hasDelta: true,
      gaps: 0,
    });
  });
});
