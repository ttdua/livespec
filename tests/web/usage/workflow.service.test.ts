import { expect, test } from "bun:test";
import { idOf, ok, type Result } from "@livespec/contracts";
import type { UsageReports } from "@livespec/usage";
import {
  changeCostBreakdown,
  workflowQuery,
} from "../../../apps/web/src/lib/features/usage/server/workflow.service.ts";

const now = new Date("2026-12-14T00:00:00Z");
const projects = {
  get: async () => ok({ settings: { value: { mode: "standard" as const } } }),
};

const must = <T>(r: Result<T, unknown>): T => {
  if (!r.ok) throw new Error("expected ok");
  return r.value;
};

test("project filter sets the target mix of its mode", async () => {
  const query = must(await workflowQuery({ window: "7d", projectId: "p1" }, now, projects));
  expect(query.targetMix).toEqual({ basic: 20, broad: 53, deep: 26, frontier: 1 });
  expect(query.projectId).toBe(idOf("project", "p1"));
});

test("without a project there is no target mix", async () => {
  const query = must(await workflowQuery({ window: "7d" }, now, projects));
  expect("targetMix" in query).toBe(false);
});

test("project and change filters are both set", async () => {
  const query = must(
    await workflowQuery({ window: "30d", projectId: "p1", changeId: "c1" }, now, projects),
  );
  expect(query.projectId).toBe(idOf("project", "p1"));
  expect(query.changeId).toBe(idOf("change", "c1"));
  expect(query.to).toEqual(now);
});

test("workflowQuery refuses a malformed id", async () => {
  expect((await workflowQuery({ window: "7d", projectId: "bad id!" }, now, projects)).ok).toBe(
    false,
  );
  expect((await workflowQuery({ window: "7d", changeId: "bad id!" }, now, projects)).ok).toBe(
    false,
  );
});

function fakeWorkflow(seen: unknown[]): Pick<UsageReports, "workflow"> {
  return {
    workflow: async (q) => {
      seen.push(q);
      return ok({
        costPerPhase: [{ phaseKind: "build", cost: { status: "priced", nanoUsd: 1 } }],
        units: { costPerUnit: [] },
      } as never);
    },
  };
}

test("changeCostBreakdown reads all retained records of the change", async () => {
  const seen: unknown[] = [];
  const out = must(
    await changeCostBreakdown(fakeWorkflow(seen), { projectId: "p1", changeId: "c1" }, now),
  );
  expect(out.perPhase).toHaveLength(1);
  expect(out.perUnit).toEqual([]);
  expect(seen[0]).toMatchObject({ from: new Date(0), to: new Date(now.getTime() + 1) });
});

test("changeCostBreakdown refuses a malformed id without calling workflow", async () => {
  const seen: unknown[] = [];
  const bad = await changeCostBreakdown(
    fakeWorkflow(seen),
    { projectId: "bad id!", changeId: "c1" },
    now,
  );
  expect(bad.ok).toBe(false);
  expect(seen).toHaveLength(0);
});
