import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, changeInfo, knownSpec, rawUnit, REQ_A, verifyRun } from "../testing/builders.ts";
import { liveBaseRuns } from "./base-runs-support.ts";
import { must, setupUnits, type Harness } from "./test-support.ts";

let h: Harness;
let runs: ReturnType<typeof liveBaseRuns>;
beforeEach(async () => {
  h = await setupUnits();
  runs = liveBaseRuns(h);
});
afterEach(async () => {
  await h.dispose();
});

const ALL_CHECKS = [
  "units-format",
  "coverage",
  "unit-classification",
  "verify-red-on-base",
  "size-limits",
];

const inPlan = (checks: readonly string[]) =>
  h.setChange(changeInfo({ phase: { id: "plan", kind: "plan", iteration: 1, checks } }));

const write = async (...names: string[]) =>
  must(
    await h.service.writePlan(
      CHANGE,
      names.map((name) => rawUnit(name, { verify: `bun test ${name}` })),
      { actor: "agent" },
    ),
  );

const withGap = () =>
  h.spec.set(CHANGE, {
    hasDelta: true,
    known: knownSpec(),
    delta: [
      {
        requirementId: REQ_A,
        name: "Login",
        capabilityId: idOf("doc", "cap"),
        scenarios: ["ok", "expired"],
      },
    ],
    capabilities: 1,
  });

const codes = (issues: readonly { code: string }[]) => issues.map((i) => i.code);
const started = () => h.verify.calls.filter((c) => c.kind === "startBase").map((c) => c.unit);

describe("preparePlanGate", () => {
  test("without a plan it reports no-plan", async () => {
    inPlan(ALL_CHECKS);
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(codes(gate.failing)).toEqual(["no-plan"]);
    expect(gate).toMatchObject({ waivable: [], units: [], reportFollows: false });
    expect(gate.plan).toBeUndefined();
  });

  test("Failing and waivable issues", async () => {
    inPlan(ALL_CHECKS);
    withGap();
    const names = Array.from({ length: 9 }, (_, i) => `u${i}`);
    await write(...names);
    for (const name of names) await runs.end(name);
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(codes(gate.failing)).toEqual(["coverage-gap"]);
    expect(codes(gate.waivable)).toEqual(["too-many-units"]);
    expect(gate.units.map((u) => u.name)).toEqual(names);
    expect(gate.plan?.revision).toBe(1);
    expect(gate.reportFollows).toBe(false);
  });

  test("Runs are started again", async () => {
    inPlan(ALL_CHECKS);
    await write("form", "api");
    await runs.end("form", verifyRun("cannot-run", { reason: "timeout" }));
    await runs.end("api");
    await h.runEffects();
    h.verify.calls.length = 0;
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(started()).toEqual(["form"]);
    expect(codes(gate.failing)).toEqual(["base-run-pending"]);
    expect(gate.reportFollows).toBe(true);
    expect(gate.runs).toEqual([
      { unit: "form", state: "running" },
      { unit: "api", state: "finished", outcome: "red" },
    ]);
    await runs.end("form");
    await h.runEffects();
    expect(h.reports.sent.map((s) => s.key)).toEqual([
      `units:base-runs:${CHANGE}:1`,
      `units:base-runs:${CHANGE}:2`,
    ]);
  });

  test("with every result known it starts nothing and no message follows", async () => {
    inPlan(ALL_CHECKS);
    await write("form");
    await runs.end("form");
    h.verify.calls.length = 0;
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(started()).toEqual([]);
    expect(gate).toMatchObject({ failing: [], reportFollows: false });
    expect(gate.runs).toEqual([{ unit: "form", state: "finished", outcome: "red" }]);
  });

  test("a message that is not sent yet stays when there is nothing to start", async () => {
    inPlan(ALL_CHECKS);
    await write("form");
    await runs.end("form");
    await h.service.preparePlanGate(CHANGE);
    await h.runEffects();
    expect(h.reports.sent).toHaveLength(1);
  });

  test("a run that is still going is not started again and its message follows", async () => {
    inPlan(ALL_CHECKS);
    await write("form");
    h.verify.calls.length = 0;
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(started()).toEqual([]);
    expect(gate.reportFollows).toBe(true);
    await runs.end("form");
    await h.runEffects();
    expect(h.reports.sent.map((s) => s.key)).toEqual([`units:base-runs:${CHANGE}:2`]);
  });

  test("a run that ends while the gate is prepared is answered by the gate", async () => {
    inPlan(ALL_CHECKS);
    await write("form");
    const list = h.verify.list.bind(h.verify);
    h.verify.list = async (changeId) => {
      h.verify.list = list;
      const before = await list(changeId);
      await runs.end("form");
      return before;
    };
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(gate).toMatchObject({ failing: [], reportFollows: false });
    await h.runEffects();
    expect(h.reports.sent).toEqual([]);
  });

  test("a run whose report nobody awaits gets one", async () => {
    inPlan(ALL_CHECKS);
    await write("form");
    await h.repo().saveBaseReport(CHANGE, { seq: 1, state: "starting" });
    expect((await h.service.preparePlanGate(CHANGE)).reportFollows).toBe(true);
    await runs.end("form");
    await h.runEffects();
    expect(h.reports.sent.map((s) => s.key)).toEqual([`units:base-runs:${CHANGE}:2`]);
  });

  test("a gate prepared while the write still checks its runs keeps its promise", async () => {
    inPlan(ALL_CHECKS);
    const list = h.verify.list.bind(h.verify);
    let promised: boolean | undefined;
    h.verify.startBase = async (req) => {
      await runs.startBase(req);
      h.verify.list = async (changeId) => {
        h.verify.list = list;
        promised = (await h.service.preparePlanGate(CHANGE)).reportFollows;
        runs.settle("form");
        return list(changeId);
      };
    };
    await write("form");
    await runs.publish();
    await h.runEffects();
    expect(promised).toBe(true);
    expect(h.reports.sent).toHaveLength(1);
  });

  test("a write that a gate took over still says that a message follows", async () => {
    inPlan(ALL_CHECKS);
    let taken: unknown;
    h.verify.startBase = async (req) => {
      h.verify.startBase = runs.startBase;
      await runs.startBase(req);
      taken = (await h.service.preparePlanGate(CHANGE)).runs;
    };
    expect((await write("form")).reportFollows).toBe(true);
    expect(taken).toEqual([{ unit: "form", state: "running" }]);
    await runs.end("form");
    await h.runEffects();
    expect(h.reports.sent).toHaveLength(1);
  });

  test("a message that is owed follows also when the phase does not name the check", async () => {
    await write("form");
    inPlan(["units-format"]);
    h.verify.calls.length = 0;
    expect((await h.service.preparePlanGate(CHANGE)).reportFollows).toBe(true);
    expect(started()).toEqual([]);
  });

  const rewrite = (verify: string) =>
    h.service.writePlan(CHANGE, [rawUnit("form", { verify })], { actor: "agent" });

  test("a plan written while the gate is prepared is the one it answers about", async () => {
    inPlan(ALL_CHECKS);
    await write("form");
    const list = h.verify.list.bind(h.verify);
    h.verify.list = async (changeId) => {
      h.verify.list = list;
      const before = await list(changeId);
      must(await rewrite("bun test new"));
      return before;
    };
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(gate.plan?.revision).toBe(2);
    expect(gate.units.map((u) => u.contract.verify)).toEqual(["bun test new"]);
    expect(gate.runs).toEqual([{ unit: "form", state: "running" }]);
    expect(gate.reportFollows).toBe(true);
  });

  test("a plan that keeps being written fails the gate", async () => {
    inPlan(ALL_CHECKS);
    await write("form");
    const list = h.verify.list.bind(h.verify);
    let writes = 0;
    const writeAndList: typeof list = async (changeId) => {
      h.verify.list = list;
      must(await rewrite(`bun test ${(writes += 1)}`));
      h.verify.list = writeAndList;
      return list(changeId);
    };
    h.verify.list = writeAndList;
    await expect(h.service.preparePlanGate(CHANGE)).rejects.toThrow("kept changing");
  });

  test("Check the phase does not name", async () => {
    await write("form");
    await runs.end("form", verifyRun("cannot-run", { reason: "timeout" }));
    withGap();
    inPlan(["units-format"]);
    h.verify.calls.length = 0;
    const gate = await h.service.preparePlanGate(CHANGE);
    expect(gate).toMatchObject({ failing: [], waivable: [] });
    expect(started()).toEqual([]);
  });
});
