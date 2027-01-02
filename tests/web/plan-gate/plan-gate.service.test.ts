import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { UnitsView } from "@livespec/units";
import { itemVersion } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import { createPlanGate } from "../../../apps/web/src/lib/features/plan-gate/server/plan-gate.service.ts";
import { requestVersion, runProgress } from "../../../apps/web/src/lib/features/requests/domain.ts";
import { digestOf } from "../../../apps/web/src/lib/server/digest.ts";
import { requestView } from "../requests/support.ts";
import { changeId, storedUnit } from "./plans.ts";

const viewOfUnits = (...names: string[]): UnitsView => ({
  plan: undefined,
  budget: 3,
  units: names.map((name) => storedUnit(name)),
  coverage: [],
  gaps: [],
});

/** The service over a gate whose plan is written once more while it is first read. */
function service(writes: number) {
  let request = requestView({ kind: "plan-gate" });
  let plan = viewOfUnits("api");
  let reads = 0;
  const gate = createPlanGate({
    requests: { get: async () => ({ ok: true, value: request }) },
    units: {
      listUnits: async () => {
        reads += 1;
        const read = plan;
        if (reads <= writes) {
          plan = viewOfUnits("api", "form");
          request = requestView({ kind: "plan-gate", contentVersion: "2" });
        }
        return read;
      },
      exitIssues: async () => [],
      planReview: async () => [],
    },
    phaseOf: async () => undefined,
    docs: { living: async () => [], preview: async () => [], delta: async () => [] },
    planId: () => "unit-plan",
  });
  return { gate, reads: () => reads, request: () => request, plan: () => plan };
}

describe("plan gate service", () => {
  test("Plan written during the read", async () => {
    const s = service(1);

    const view = await s.gate.view(idOf("request", "rq-1"));

    expect(view?.contentVersion).toBe("2");
    expect(view?.units.map(({ name }) => name)).toEqual(["api", "form"]);
    expect(s.reads()).toBe(2);
  });

  test("Base run ends while the gate is open: the version is that of the shown runs", async () => {
    const s = service(0);

    const view = await s.gate.view(idOf("request", "rq-1"));

    const shown = requestVersion(s.request(), digestOf, runProgress(s.plan()));
    expect(view?.version).toBe(itemVersion(shown));
    expect(s.reads()).toBe(1);
  });

  test("Change without a delta", async () => {
    const s = service(0);

    const view = await s.gate.view(idOf("request", "rq-1"));

    expect(view?.hasDelta).toBe(false);
  });

  test("Request of another kind", async () => {
    const gate = createPlanGate({
      requests: { get: async () => ({ ok: true, value: requestView() }) },
      units: {
        listUnits: async () => viewOfUnits(),
        exitIssues: async () => [],
        planReview: async () => [],
      },
      phaseOf: async () => ({
        projectId: idOf("project", "p-1"),
        name: "c",
        stage: "closed",
        paused: false,
        pastPlan: false,
      }),
      docs: { living: async () => [], preview: async () => [], delta: async () => [] },
      planId: () => `unit-plan:${changeId}`,
    });

    expect(await gate.view(idOf("request", "rq-1"))).toBeUndefined();
  });
});

test("Base run ends while the gate is open: one that ends after the units were read", async () => {
  const request = requestView({ kind: "plan-gate" });
  const running: UnitsView = {
    ...viewOfUnits(),
    units: [storedUnit("api", { baseRun: { state: "running", runId: idOf("verify-run", "v1") } })],
  };
  let stored = running;
  const gate = createPlanGate({
    requests: { get: async () => ({ ok: true, value: request }) },
    units: {
      listUnits: async () => stored,
      exitIssues: async () => {
        stored = viewOfUnits("api");
        return [];
      },
      planReview: async () => [],
    },
    phaseOf: async () => ({
      projectId: idOf("project", "p-1"),
      name: "c",
      stage: "started",
      paused: false,
      pastPlan: false,
      phase: { id: "plan", kind: "plan", iteration: 1, checks: [] },
    }),
    docs: { living: async () => [], preview: async () => [], delta: async () => [] },
    planId: () => "unit-plan",
  });

  const view = await gate.view(idOf("request", "rq-1"));

  const item = requestVersion(request, digestOf, runProgress(stored));
  expect(view?.units[0]?.run.state).toBe("running");
  expect(view?.version).not.toBe(itemVersion(item));
});
