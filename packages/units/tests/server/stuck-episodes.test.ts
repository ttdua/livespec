import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId, type UnitId } from "@livespec/contracts";
import { attachUnitsLifecycle } from "../../src/server/lifecycle.ts";
import { CHANGE, changeInfo, PROJECT, rawUnit } from "../testing/builders.ts";
import {
  answered,
  must,
  planInBuild,
  rawPlan,
  reviewsChanged,
  round,
  SESSION,
  setupUnits,
  stuckUnits,
  withdrawn,
  type Harness,
} from "./test-support.ts";

let h: Harness;
let stop: () => void;
beforeEach(async () => {
  h = await setupUnits();
  stop = attachUnitsLifecycle(h.bus, h.service, h.deps);
});
afterEach(async () => {
  stop();
  await h.dispose();
});

const NO_LONGER_STUCK = "the unit is no longer stuck";
const DROPPED = "the unit was dropped";

/** Sets the open findings of each unit without publishing; a unit left out was never reviewed. */
const findings = (...units: readonly (readonly [UnitId, number])[]) =>
  h.reviews.set(
    CHANGE,
    new Map(units.map(([id, open]) => [id, { latestClean: open === 0, openFindings: open }])),
  );

async function publishReviews(): Promise<void> {
  const report = await h.bus.publish([reviewsChanged()]);
  expect(report.failures).toEqual([]);
}

async function closeFinding(id: UnitId): Promise<void> {
  findings([id, 0]);
  await publishReviews();
}

async function openFinding(id: UnitId): Promise<void> {
  findings([id, 1]);
  await publishReviews();
}

const unitNamed = async (name: string) =>
  (await h.service.listUnits(CHANGE)).units.find((u) => u.name === name)!;
const requestOf = async (name: string) => (await unitNamed(name)).stuckRequestId;
const budgetFromOf = async (id: UnitId) => (await h.repo().unitById(id))?.budgetFrom;
const lastRound = async (id: UnitId) =>
  (await h.repo().receipts(CHANGE)).filter((r) => r.unitId === id && r.kind === "finish").at(-1)
    ?.round;
const refusedStart = async (id: UnitId) =>
  expect(await h.service.start(id, {})).toMatchObject({
    ok: false,
    error: { code: "unit-stuck" },
  });

/** Plans the named units in `build` with a budget of 1 round and merges each green in it. */
async function mergedOnLastRound(...names: string[]): Promise<UnitId[]> {
  h.limits.set(CHANGE, { fixRounds: 1, maxUnits: 8, maxCapabilities: 3 });
  const ids = await planInBuild(h, ...names);
  for (const [index, id] of ids.entries()) await round(h, id, names[index]!, "green");
  return ids;
}

/** `form` is stuck by `open` findings after its last round and has its Stuck request. */
async function askedForm(open = 1): Promise<{ form: UnitId; request: RequestId }> {
  const [form] = await mergedOnLastRound("form");
  findings([form!, open]);
  await refusedStart(form!);
  return { form: form!, request: h.requests.stuck[0]!.id };
}

describe("end of a stuck episode", () => {
  test("Unit stuck again gets a new request", async () => {
    const { form, request } = await askedForm();
    await closeFinding(form);
    await openFinding(form);
    await refusedStart(form);
    const second = h.requests.stuck[1]!.id;
    expect(h.requests.withdrawn).toEqual([{ id: request, reason: NO_LONGER_STUCK }]);
    expect(h.requests.stuck).toHaveLength(2);
    expect(await requestOf("form")).toBe(second);
    await h.bus.publish([answered(second, "continue")]);
    expect((await unitNamed("form")).status).not.toBe("stuck");
    await round(h, form, "form", "green");
    expect(await lastRound(form)).toBe(1);
  });

  test("Stuck again after stop", async () => {
    const { form, request } = await askedForm();
    await h.bus.publish([answered(request, "stop")]);
    await closeFinding(form);
    await openFinding(form);
    await refusedStart(form);
    expect(h.requests.stuck).toHaveLength(2);
    expect(await requestOf("form")).toBe(h.requests.stuck[1]!.id);
  });

  test("Unit that stays stuck is not asked again", async () => {
    const [form, api] = await stuckUnits(h, "form", "api");
    const ids = h.requests.stuck.map((s) => s.id);
    await h.bus.publish([answered(ids[0]!, "stop")]);
    await h.bus.publish([withdrawn(ids[1]!)]);
    await publishReviews();
    await refusedStart(form!);
    await refusedStart(api!);
    expect(h.requests.stuck.map((s) => s.id)).toEqual(ids);
    expect([await requestOf("form"), await requestOf("api")]).toEqual(ids);
    expect(h.requests.withdrawn).toEqual([]);
  });

  test("Another open finding keeps the request", async () => {
    const { form, request } = await askedForm(2);
    findings([form, 1]);
    await publishReviews();
    expect(await requestOf("form")).toBe(request);
    expect(h.requests.withdrawn).toEqual([]);
  });

  test("Continue for a unit that is not stuck", async () => {
    const { form, request } = await askedForm();
    const budgetFrom = await budgetFromOf(form);
    findings([form, 0]);
    await h.bus.publish([answered(request, "continue")]);
    expect(await requestOf("form")).toBeUndefined();
    expect(await budgetFromOf(form)).toBe(budgetFrom);
  });

  test("Stuck unit left out of a rewritten plan", async () => {
    const [form] = await mergedOnLastRound("form", "api");
    findings([form!, 1]);
    await refusedStart(form!);
    const request = h.requests.stuck[0]!.id;
    h.setPhase("plan");
    await h.bus.publish([
      {
        id: idOf("event", "return-plan"),
        type: "change.phase-returned",
        occurredAt: new Date(0),
        projectId: PROJECT,
        payload: {
          changeId: CHANGE,
          phaseId: "plan",
          phaseKind: "plan",
          iteration: 2,
          reason: "redo",
        },
      },
    ]);
    must(await h.service.writePlan(CHANGE, rawPlan("api"), { actor: "agent" }));
    expect(await unitNamed("form")).toMatchObject({ dropped: true });
    expect(await requestOf("form")).toBeUndefined();
    expect(h.requests.withdrawn).toEqual([{ id: request, reason: DROPPED }]);
  });

  test("Applied amendment ends the stuck episode", async () => {
    const [form] = await stuckUnits(h, "form", "api");
    const ids = h.requests.stuck.map((s) => s.id);
    const {
      name: _n,
      difficulty: _d,
      ...contract
    } = rawUnit("form", { verify: "bun test form-v2.test.ts" });
    const ask = async (raw: unknown) =>
      must(await h.service.requestAmendment(CHANGE, raw, { sessionId: SESSION }));
    const edit = await ask({ op: "edit", unitName: "form", contract, reason: "new test" });
    const drop = await ask({ op: "drop", unitName: "api", reason: "out of scope" });
    await h.bus.publish([answered(edit.requestId, "approve")]);
    await h.bus.publish([answered(drop.requestId, "approve")]);
    expect(h.requests.withdrawn).toEqual([
      { id: ids[0]!, reason: NO_LONGER_STUCK },
      { id: ids[1]!, reason: DROPPED },
    ]);
    expect(await requestOf("form")).toBeUndefined();
    expect(await requestOf("api")).toBeUndefined();
    await round(h, form!, "form", "green");
    expect(await lastRound(form!)).toBe(1);
  });

  test("an edit approved before the end of the episode was recorded", async () => {
    const { form, request } = await askedForm();
    await h.bus.publish([answered(request, "stop")]);
    const {
      name: _n,
      difficulty: _d,
      ...contract
    } = rawUnit("form", { verify: "bun test form-v2.test.ts" });
    const edit = must(
      await h.service.requestAmendment(
        CHANGE,
        { op: "edit", unitName: "form", contract, reason: "new test" },
        { sessionId: SESSION },
      ),
    );
    const budgetFrom = await budgetFromOf(form);
    findings([form, 0]);
    await h.bus.publish([answered(edit.requestId, "approve")]);
    expect(h.requests.withdrawn).toEqual([{ id: request, reason: NO_LONGER_STUCK }]);
    expect((await unitNamed("form")).status).toBe("stuck");
    expect(await requestOf("form")).toBeUndefined();
    expect(await budgetFromOf(form)).toBe(budgetFrom);
    await refusedStart(form);
    expect(h.requests.stuck).toHaveLength(2);
    expect(await requestOf("form")).toBe(h.requests.stuck[1]!.id);
  });

  test("Finding closed while the request is raised", async () => {
    const [form] = await mergedOnLastRound("form");
    findings([form!, 1]);
    const raise = h.requests.raiseStuck.bind(h.requests);
    h.requests.raiseStuck = async (req) => {
      findings([form!, 0]);
      return raise(req);
    };
    await refusedStart(form!);
    expect(await requestOf("form")).toBeUndefined();
    expect(h.requests.withdrawn).toEqual([
      { id: h.requests.stuck[0]!.id, reason: NO_LONGER_STUCK },
    ]);
  });

  test("End of an episode publishes once", async () => {
    const { form } = await askedForm();
    const before = h.unitsChanged().length;
    await closeFinding(form);
    expect(h.unitsChanged()).toHaveLength(before + 1);
    await publishReviews();
    expect(h.unitsChanged()).toHaveLength(before + 1);
  });

  test("a change that is not started is left alone", async () => {
    const { form, request } = await askedForm();
    findings([form, 0]);
    h.setChange(changeInfo({ stage: "closed" }));
    await publishReviews();
    expect(await requestOf("form")).toBe(request);
    expect(h.requests.withdrawn).toEqual([]);
  });

  test("a unit whose request cannot be withdrawn does not hold back another", async () => {
    const [form, api] = await mergedOnLastRound("form", "api");
    findings([form!, 1], [api!, 1]);
    await refusedStart(form!);
    await refusedStart(api!);
    const first = h.requests.stuck[0]!.id;
    const withdraw = h.requests.withdrawStuck.bind(h.requests);
    h.requests.withdrawStuck = async (id, reason) => {
      if (id === first) throw new Error("down");
      await withdraw(id, reason);
    };
    findings([form!, 0], [api!, 0]);
    await publishReviews();
    expect(await requestOf("api")).toBeUndefined();
    expect(await requestOf("form")).toBe(first);
    const warnings = h.logger.logs.filter((l) => l.level === "warn").map((l) => l.fields);
    const failed = {
      changeId: CHANGE,
      unitId: form!,
      code: "episode-check-failed",
      errorName: "Error",
    };
    expect(warnings).toEqual([failed, failed]);
    expect((await h.effects()).filter((e) => e.kind === "units.resume")).toHaveLength(1);
  });

  test("a change that cannot be read is logged and retried", async () => {
    const { form } = await askedForm();
    findings([form, 0]);
    const get = h.changeFacts.get.bind(h.changeFacts);
    h.changeFacts.get = async () => {
      h.changeFacts.get = get;
      throw new Error("changes down");
    };

    await publishReviews();

    const warnings = h.logger.logs.filter((l) => l.level === "warn").map((l) => l.fields);
    expect(warnings).toEqual([
      { changeId: CHANGE, code: "episode-check-failed", errorName: "Error" },
    ]);
    expect((await h.effects()).filter((e) => e.kind === "units.resume")).toEqual([
      { kind: "units.resume", state: "pending", consecutive_failures: 0 },
    ]);
    await h.runEffects();
    expect(await requestOf("form")).toBeUndefined();
  });
});
