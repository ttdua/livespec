import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createUnitsService } from "../../src/server/units-service.ts";
import { CHANGE, changeInfo, PROJECT, rawUnit, verifyRun } from "../testing/builders.ts";
import { failNextList, liveBaseRuns } from "./base-runs-support.ts";
import { must, rawPlan, setupUnits, type Harness } from "./test-support.ts";

let h: Harness;
let runs: ReturnType<typeof liveBaseRuns>;
beforeEach(async () => {
  h = await setupUnits();
  runs = liveBaseRuns(h);
});
afterEach(async () => {
  await h.dispose();
});

const write = async (raw: unknown = rawPlan("form", "api")) =>
  must(await h.service.writePlan(CHANGE, raw, { actor: "agent" }));

const sent = () => h.reports.sent.map((s) => s.text);
const stored = async () => (await h.effects()).filter((e) => e.kind === "units.base-runs");
const message = (...lines: string[]) =>
  ["The base runs of the plan have ended.", ...lines].join("\n");
const retryLater = async () => {
  h.clock.advance(3_600_000);
  await h.runEffects();
};
const timedOut = verifyRun("cannot-run", { reason: "timeout" });

describe("Message after the base runs", () => {
  test("One message for all units", async () => {
    const answer = await write();
    expect(answer.reportFollows).toBe(true);
    expect(answer.runs).toEqual([
      { unit: "form", state: "running" },
      { unit: "api", state: "running" },
    ]);
    await runs.end("form");
    await h.runEffects();
    expect(sent()).toEqual([]);
    await runs.end("api", timedOut);
    await h.runEffects();
    expect(h.reports.sent).toEqual([
      {
        projectId: PROJECT,
        changeId: CHANGE,
        key: `units:base-runs:${CHANGE}:1`,
        text: message("- form: red", "- api: could not run (timeout)"),
      },
    ]);
  });

  test("two runs that end at once store one message", async () => {
    await write();
    runs.settle("form");
    runs.settle("api");
    await Promise.all([runs.publish(), runs.publish()]);
    expect(await stored()).toHaveLength(1);
    await h.runEffects();
    expect(sent()).toHaveLength(1);
  });

  test("Known results send no message", async () => {
    await write();
    await runs.end("form");
    await runs.end("api");
    await h.runEffects();
    const again = await write();
    expect(again.runs).toEqual([
      { unit: "form", state: "finished", outcome: "red" },
      { unit: "api", state: "finished", outcome: "red" },
    ]);
    expect(again.reportFollows).toBe(false);
    await h.runEffects();
    expect(await stored()).toHaveLength(1);
    expect(sent()).toHaveLength(1);
  });

  test("Run that cannot start", async () => {
    h.verify.startBase = async () => {
      throw new Error("no worktree");
    };
    const answer = await write();
    expect(answer.runs).toEqual([
      { unit: "form", state: "not-started" },
      { unit: "api", state: "not-started" },
    ]);
    expect(answer.reportFollows).toBe(false);
    await h.runEffects();
    expect(await stored()).toEqual([]);
  });

  test("Runs end before the answer", async () => {
    h.verify.startBase = async (req) => {
      await runs.startBase(req);
      await runs.end(req.unit);
    };
    const answer = await write();
    expect(answer.runs).toEqual([
      { unit: "form", state: "finished", outcome: "red" },
      { unit: "api", state: "finished", outcome: "red" },
    ]);
    expect(answer.view.units.map((u) => u.baseRun.state)).toEqual(["finished", "finished"]);
    expect(answer.reportFollows).toBe(false);
    await h.runEffects();
    expect(await stored()).toEqual([]);
  });

  test("a run that ends after the others started, before the check, ends the wait", async () => {
    h.verify.startBase = async (req) => {
      await runs.startBase(req);
      if (req.unit === "api") await runs.end("form");
    };
    const answer = await write();
    expect(answer.reportFollows).toBe(true);
    await runs.end("api");
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red", "- api: red")]);
  });

  test("Plan replaced while it runs", async () => {
    await write([rawUnit("form", { verify: "bun test old" })]);
    await write([rawUnit("form", { verify: "bun test new" })]);
    await runs.end("form");
    await h.runEffects();
    expect(sent()).toEqual([]);
    await runs.end("form", verifyRun("green"));
    await h.runEffects();
    expect(sent()).toEqual([message("- form: green, it already passes on the base")]);
  });

  test("a run of an older plan that is still going does not hold the message", async () => {
    await write([rawUnit("form", { verify: "bun test old" })]);
    await write([rawUnit("api", { verify: "bun test new" })]);
    await runs.end("api");
    await h.runEffects();
    expect(sent()).toEqual([message("- api: red")]);
  });

  test("a message stored for an older plan is not sent", async () => {
    await write([rawUnit("form", { verify: "bun test old" })]);
    await runs.end("form");
    await write([rawUnit("form", { verify: "bun test new" })]);
    await h.runEffects();
    expect(sent()).toEqual([]);
  });

  test("a plan written while the message is built makes it obsolete", async () => {
    await write([rawUnit("form", { verify: "bun test old" })]);
    await runs.end("form");
    const list = h.verify.list.bind(h.verify);
    h.verify.list = async (changeId) => {
      h.verify.list = list;
      await write([rawUnit("form", { verify: "bun test new" })]);
      return list(changeId);
    };
    await h.runEffects();
    expect(sent()).toEqual([]);
  });

  test.each([
    ["a closed change", { stage: "closed" as const }],
    [
      "a change outside plan",
      { phase: { id: "build", kind: "build" as const, iteration: 1, checks: [] } },
    ],
  ])("nothing is sent to %s", async (_label, patch) => {
    await write();
    await runs.end("form");
    await runs.end("api");
    h.setChange(changeInfo(patch));
    await h.runEffects();
    expect(sent()).toEqual([]);
    expect(await stored()).toMatchObject([{ state: "done" }]);
  });

  test("Check fails once", async () => {
    await write();
    await runs.end("form");
    failNextList(h);
    await runs.end("api");
    expect(await stored()).toEqual([]);
    await h.runEffects();
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red", "- api: red")]);
  });

  test("a check the command cannot make is left to units.resume", async () => {
    failNextList(h);
    const answer = await write([rawUnit("form")]);
    expect(answer.reportFollows).toBe(true);
    expect(answer.runs).toEqual([{ unit: "form", state: "running" }]);
    expect(await h.effects()).toMatchObject([{ kind: "units.resume", state: "pending" }]);
    runs.settle("form");
    await h.runEffects();
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red")]);
  });

  test("a report the command cannot end is left to units.resume", async () => {
    let failed = false;
    const repos = h.deps.repos;
    const service = createUnitsService({
      ...h.deps,
      repos: (db) => {
        const repo = repos(db);
        return {
          ...repo,
          saveBaseReport: async (changeId, report) => {
            if (report.state === "done" && !failed) {
              failed = true;
              throw new Error("not saved");
            }
            await repo.saveBaseReport(changeId, report);
          },
        };
      },
    });
    h.verify.startBase = async (req) => {
      await runs.startBase(req);
      runs.settle(req.unit);
    };
    const answer = must(await service.writePlan(CHANGE, [rawUnit("form")], { actor: "agent" }));
    expect(answer.reportFollows).toBe(true);
    await h.runEffects();
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red")]);
  });

  test("a message follows when a finished run ends the report before the command does", async () => {
    h.verify.startBase = async (req) => {
      await runs.startBase(req);
      runs.settle(req.unit);
    };
    const list = h.verify.list.bind(h.verify);
    h.verify.list = async (changeId) => {
      h.verify.list = list;
      const listed = await list(changeId);
      await runs.publish();
      return listed;
    };
    expect((await write([rawUnit("form")])).reportFollows).toBe(true);
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red")]);
  });

  /** A command with a newer report takes over while the write starts its run. */
  const takenOver = () => {
    h.verify.startBase = async (req) => {
      await runs.startBase(req);
      await h.repo().saveBaseReport(CHANGE, { seq: 2, state: "starting" });
    };
  };

  /** What happens right after the write listed the runs as running. */
  const afterList = (then: () => Promise<void>) => {
    const list = h.verify.list.bind(h.verify);
    h.verify.list = async (changeId) => {
      h.verify.list = list;
      const listed = await list(changeId);
      await then();
      return listed;
    };
  };

  /** The newer command answers its results itself, which ends its report only. */
  const endNewerReport = async () => {
    if ((await h.repo().baseReport(CHANGE))?.seq !== 2) return;
    await h.repo().saveBaseReport(CHANGE, { seq: 2, state: "done" });
  };

  test("a write that was taken over and cannot list its runs still gets its message", async () => {
    takenOver();
    failNextList(h);
    const answer = await write([rawUnit("form")]);
    expect(answer.runs).toEqual([{ unit: "form", state: "running" }]);
    expect(answer.reportFollows).toBe(true);
    await endNewerReport();
    await runs.end("form");
    await h.runEffects();
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red")]);
  });

  test("runs that ended before the newer report did are answered with their results", async () => {
    takenOver();
    afterList(async () => {
      runs.settle("form");
      await endNewerReport();
    });
    const answer = await write([rawUnit("form")]);
    expect(answer.runs).toEqual([{ unit: "form", state: "finished", outcome: "red" }]);
    expect(answer.reportFollows).toBe(false);
  });

  test("a run still going after the newer report ended gets a message", async () => {
    takenOver();
    afterList(endNewerReport);
    const answer = await write([rawUnit("form")]);
    expect(answer.runs).toEqual([{ unit: "form", state: "running" }]);
    expect(answer.reportFollows).toBe(true);
    await runs.end("form");
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red")]);
  });

  test("the promise holds when the newer command answers its own results later", async () => {
    takenOver();
    expect((await write([rawUnit("form")])).reportFollows).toBe(true);
    await endNewerReport();
    await runs.end("form");
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red")]);
  });

  test("a report that cannot start to wait is ended without a restart", async () => {
    let failed = false;
    const repos = h.deps.repos;
    const service = createUnitsService({
      ...h.deps,
      repos: (db) => {
        const repo = repos(db);
        return {
          ...repo,
          saveBaseReport: async (changeId, report) => {
            if (report.state === "waiting" && !failed) {
              failed = true;
              throw new Error("not saved");
            }
            await repo.saveBaseReport(changeId, report);
          },
        };
      },
    });
    const answer = must(await service.writePlan(CHANGE, [rawUnit("form")], { actor: "agent" }));
    expect(answer.reportFollows).toBe(true);
    await runs.end("form");
    await h.runEffects();
    await h.runEffects();
    expect(sent()).toEqual([message("- form: red")]);
  });

  test("units.resume leaves a report whose runs are still being started", async () => {
    const reached = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    h.verify.startBase = async (req) => {
      reached.resolve();
      await release.promise;
      await runs.startBase(req);
    };
    const writing = write([rawUnit("form")]);
    await reached.promise;
    await h.service.resumeAnswers();
    await h.deps.requests.transact((uow) =>
      uow.rearmEffect({ kind: "units.resume", idempotencyKey: "units-resume", payload: {} }),
    );
    await h.runEffects();
    expect(await stored()).toEqual([]);
    release.resolve();
    expect((await writing).reportFollows).toBe(true);
  });

  test("Send fails once", async () => {
    await write([rawUnit("form")]);
    await runs.end("form");
    h.reports.failNext();
    await h.runEffects();
    expect(sent()).toEqual([]);
    await retryLater();
    await retryLater();
    expect(sent()).toEqual([message("- form: red")]);
  });
});

describe("Base runs cut by a stop", () => {
  /** What an app start does after the runner's recovery. */
  const restart = async () => {
    runs.interrupt();
    const service = createUnitsService(h.deps);
    await service.resumeReports();
    await h.runEffects();
    return service;
  };

  test("Stop while a run is going", async () => {
    await write([rawUnit("form")]);
    const service = await restart();
    await service.resumeReports();
    await h.runEffects();
    expect(sent()).toEqual([message("- form: could not run (cancelled)")]);
  });

  test("Stop before the runs started", async () => {
    h.setChange(
      changeInfo({
        phase: { id: "plan", kind: "plan", iteration: 1, checks: ["verify-red-on-base"] },
      }),
    );
    const reached = Promise.withResolvers<void>();
    h.verify.startBase = () => {
      reached.resolve();
      return new Promise<void>(() => {});
    };
    void h.service.writePlan(CHANGE, [rawUnit("form")], { actor: "agent" });
    await reached.promise;
    await restart();
    expect(sent()).toEqual([message("- form: not started")]);

    h.verify.startBase = runs.startBase;
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(gate.reportFollows).toBe(true);
    expect(gate.failing.map((i) => i.code)).toEqual(["base-run-pending"]);
  });

  test("one report that cannot be resumed does not hold back another", async () => {
    const other = idOf("change", "chg-2");
    await h.repo().saveBaseReport(other, { seq: 1, state: "starting" });
    await h.repo().saveBaseReport(CHANGE, { seq: 1, state: "starting" });
    const list = h.verify.list.bind(h.verify);
    h.verify.list = async (changeId) => {
      if (changeId === other) throw new Error("runs unreadable");
      return list(changeId);
    };
    await h.service.resumeReports();
    expect(await h.repo().baseReport(CHANGE)).toEqual({ seq: 1, state: "done" });
    expect(await h.repo().baseReport(other)).toEqual({ seq: 1, state: "waiting" });
  });

  test("a check that fails at app start is tried again by units.resume", async () => {
    await write([rawUnit("form")]);
    runs.interrupt();
    failNextList(h);
    await h.service.resumeReports();
    await h.runEffects();
    await h.runEffects();
    expect(sent()).toEqual([message("- form: could not run (cancelled)")]);
  });
});
