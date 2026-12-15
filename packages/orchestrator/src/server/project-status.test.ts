import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

describe("project status", () => {
  test("Status of the project", async () => {
    const s = await setup();
    s.changes.setOpen(P1, [{ id: "c1", title: "per-ip-cap", status: "running" }]);
    s.shapings.setOpen(P1, [{ id: "sh1", title: "Rate limits", status: "investigating" }]);
    s.requests.setWaiting(P1, [{ id: "rq1", kind: "question", title: "Which limit?" }]);
    const r = await s.service.projectStatus(P1);
    expect(r).toEqual({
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
    expect(s.tracer.spans.at(-1)?.name).toBe("orchestrator.project-status");
  });

  test("A removed project is refused", async () => {
    const s = await setup();
    const r = await s.service.projectStatus(idOf("project", "gone"));
    expect(!r.ok && r.error.code).toBe("project-not-found");
  });
});
