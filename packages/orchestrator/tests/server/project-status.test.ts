import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

describe("project status", () => {
  test("Status of the project", async () => {
    const s = await setup();
    s.changes.setOpen(P1, [{ id: "c1", title: "per-ip-cap", status: "running" }]);
    s.shapings.setOpen(P1, [{ id: "sh1", title: "Rate limits", status: "investigating" }]);
    s.requests.setWaiting(P1, [{ id: "rq1", kind: "question", title: "Which limit?" }]);
    const r = await s.service.projectStatus(P1);
    expect(r).toStrictEqual({
      ok: true,
      value: {
        subject: { kind: "project", id: P1, title: "acme/shop" },
        phase: "",
        status: "",
        openRequests: [{ id: "rq1", kind: "question", title: "Which limit?" }],
        units: [
          { id: "c1", title: "per-ip-cap", status: "running" },
          { id: "sh1", title: "Rate limits", status: "investigating" },
        ],
        allowedActions: [],
      },
    });
    expect(s.tracer.spans.map((span) => span.name)).toContain("orchestrator.project-status");
  });

  test("get_status returns no openedAt", async () => {
    const s = await setup();
    const openedAt = new Date("2027-01-01T00:00:00Z");
    s.changes.setOpen(P1, [{ id: "c1", title: "one", status: "running", openedAt }]);
    s.shapings.setOpen(P1, [{ id: "sh1", title: "two", status: "investigating", openedAt }]);
    s.requests.setWaiting(P1, [{ id: "rq1", kind: "question", title: "three", openedAt }]);
    const r = must(await s.service.projectStatus(P1));
    expect(r.units.map((unit) => Object.keys(unit))).toEqual([
      ["id", "title", "status"],
      ["id", "title", "status"],
    ]);
    expect(r.openRequests.map((request) => Object.keys(request))).toEqual([
      ["id", "kind", "title"],
    ]);
  });

  test("Status names the issues being handled", async () => {
    const s = await setup();
    const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started" });
    s.changes.add({ id: "c2", projectId: P1, stage: "started" });
    s.changes.setOpen(P1, [
      { id: "c1", title: "one", status: "running" },
      { id: "c2", title: "two", status: "running" },
    ]);
    s.shapings.setOpen(P1, [
      { id: "sh1", title: "Rate limits", status: "investigating", issues: [12, 15] },
    ]);
    const attached = await s.routing.record({
      projectId: P1,
      messageId: "msg-1",
      routing: { decision: "attach", changeId: c1, issues: [7] },
      reason: "explicit reference",
      evidence: ["x"],
    });
    expect(attached.ok).toBe(true);
    const r = await s.service.projectStatus(P1);
    expect(r.ok && r.value.units).toStrictEqual([
      { id: "c1", title: "one", status: "running", issues: [7] },
      { id: "c2", title: "two", status: "running" },
      { id: "sh1", title: "Rate limits", status: "investigating", issues: [12, 15] },
    ]);
  });

  test("A removed project is refused", async () => {
    const s = await setup();
    const r = await s.service.projectStatus(idOf("project", "gone"));
    expect(!r.ok && r.error.code).toBe("project-not-found");
  });
});
