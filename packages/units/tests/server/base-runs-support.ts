import { idOf, type DomainEvent } from "@livespec/contracts";
import { attachUnitsLifecycle } from "../../src/server/lifecycle.ts";
import type { VerifyRunListing } from "../../src/server/ports.ts";
import type { VerifyResult } from "../../src/domain/unit.ts";
import { CHANGE, PROJECT, verifyRun } from "../testing/builders.ts";
import type { Harness } from "./test-support.ts";

let events = 0;

const finishedEvent = (outcome: VerifyResult["outcome"]): DomainEvent => ({
  id: idOf("event", `verify-${(events += 1)}`),
  type: "verify.finished",
  occurredAt: new Date(0),
  projectId: PROJECT,
  payload: { runId: idOf("verify-run", "base"), changeId: CHANGE, outcome },
});

/**
 * Base runs that stay running until the test ends them, with the runner's memo of runs that are
 * going or have a result; the units lifecycle hears of every end.
 */
export function liveBaseRuns(h: Harness) {
  attachUnitsLifecycle(h.bus, h.service, h.deps);
  const runs: VerifyRunListing[] = [];
  const store = () => h.verify.setList(CHANGE, [...runs]);
  const known = (unit: string, baseSha: string, command: string) =>
    runs.some(
      (r) =>
        r.unit === unit &&
        r.baseSha === baseSha &&
        r.command === command &&
        (r.state === "running" || r.result.outcome !== "cannot-run"),
    );
  const startBase = async (req: { unit: string; base: string; command: string }) => {
    h.verify.calls.push({ kind: "startBase", unit: req.unit, command: req.command });
    if (known(req.unit, req.base, req.command)) return;
    runs.push({
      runId: idOf("verify-run", `base-${runs.length + 1}`),
      unit: req.unit,
      kind: "base",
      baseSha: req.base,
      command: req.command,
      state: "running",
    });
    store();
  };
  h.verify.startBase = startBase;
  /** Stores the result of the unit's oldest running run, without its event. */
  const settle = (unit: string, result: VerifyResult = verifyRun("red")) => {
    const at = runs.findIndex((r) => r.unit === unit && r.state === "running");
    const run = runs[at];
    if (run === undefined) throw new Error(`no running base run of ${unit}`);
    runs[at] = { ...run, state: "finished", result };
    store();
  };
  const publish = async () => {
    const report = await h.bus.publish([finishedEvent("red")]);
    if (report.failures.length > 0) throw new Error("verify.finished failed");
  };
  return {
    startBase,
    settle,
    publish,
    end: async (unit: string, result?: VerifyResult) => {
      settle(unit, result);
      await publish();
    },
    /** What the runner's recovery does to the runs a stop interrupted. */
    interrupt: () => {
      for (const run of runs.filter((r) => r.state === "running")) {
        settle(run.unit!, verifyRun("cannot-run", { reason: "cancelled" }));
      }
    },
  };
}

/** Makes the next listing of the runs reject. */
export function failNextList(h: Harness): void {
  const list = h.verify.list.bind(h.verify);
  h.verify.list = async () => {
    h.verify.list = list;
    throw new Error("runs unreadable");
  };
}
