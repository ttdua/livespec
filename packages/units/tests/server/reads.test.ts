import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId, type UnitId } from "@livespec/contracts";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { sqliteUnitRepositories, unitsMigrations } from "../../src/store/index.ts";
import { CHANGE, REQ_A, changeInfo, knownSpec, rawUnit, verifyRun } from "../testing/builders.ts";
import type { UnitsDb, UnitsServiceDeps } from "../../src/server/deps.ts";
import type { UnitRepository, VerifyRunListing } from "../../src/server/ports.ts";
import { createUnitsService } from "../../src/server/units-service.ts";
import { must, planInBuild, rawPlan, round, setupUnits, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupUnits();
});
afterEach(async () => {
  await h.dispose();
});

const PLAN_CHECKS = ["units-format", "coverage", "unit-classification", "verify-red-on-base"];
const planExit = (checks: readonly string[], iteration = 1) =>
  h.service.exitIssues({
    changeId: CHANGE,
    phase: { id: "plan", kind: "plan", checks },
    iteration,
  });
const buildExit = () =>
  h.service.exitIssues({
    changeId: CHANGE,
    phase: { id: "build", kind: "build", checks: [] },
    iteration: 1,
  });
const codes = (issues: readonly { code: string; subject?: string }[]) =>
  issues.map((i) => [i.code, i.subject]);

const baseRun = (unit: string, patch: Partial<VerifyRunListing> = {}): VerifyRunListing => ({
  runId: idOf("verify-run", `base-${unit}`),
  unit,
  kind: "base",
  baseSha: "change-head",
  command: `bun test ${unit}.test.ts`,
  state: "finished",
  result: verifyRun("red"),
  ...patch,
});

const running = (unit: string, runId = idOf("verify-run", `base-${unit}`)): VerifyRunListing => ({
  runId,
  unit,
  kind: "base",
  baseSha: "change-head",
  command: `bun test ${unit}.test.ts`,
  state: "running",
});

const withDelta = (scenarios = ["ok", "expired"]) =>
  h.spec.set(CHANGE, {
    hasDelta: true,
    known: knownSpec(),
    delta: [{ requirementId: REQ_A, name: "Login", capabilityId: idOf("doc", "cap"), scenarios }],
    capabilities: 1,
  });

describe("exitIssues for a plan phase", () => {
  test("only the named checks run", async () => {
    const { view } = must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    withDelta();
    h.verify.setList(CHANGE, [baseRun("form", { result: verifyRun("green") })]);
    expect(codes(await planExit(["units-format"]))).toEqual([]);
    expect(codes(await planExit(["coverage"]))).toEqual([["coverage-gap", undefined]]);
    expect(codes(await planExit(["verify-red-on-base"]))).toEqual([
      ["green-on-base", view.units[0]!.id],
    ]);
    expect(codes(await planExit(PLAN_CHECKS))).toEqual([
      ["coverage-gap", undefined],
      ["green-on-base", view.units[0]!.id],
    ]);
  });

  test("a running base run is pending; red on base passes", async () => {
    const { view } = must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    h.verify.setList(CHANGE, [running("form")]);
    expect(codes(await planExit(["verify-red-on-base"]))).toEqual([
      ["base-run-pending", view.units[0]!.id],
    ]);
    h.verify.setList(CHANGE, [baseRun("form")]);
    expect(await planExit(["verify-red-on-base"])).toEqual([]);
  });

  test("size-limits: nine units with a delta, waived by the approved gate of the iteration", async () => {
    const names = Array.from({ length: 9 }, (_, i) => `u${i}`);
    must(await h.service.writePlan(CHANGE, rawPlan(...names), { actor: "agent" }));
    withDelta(["ok"]);
    expect(codes(await planExit(["size-limits"]))).toEqual([["too-many-units", undefined]]);
    h.gates.approve(CHANGE, "plan", 1);
    expect(await planExit(["size-limits"], 2)).toHaveLength(1);
    expect(await planExit(["size-limits"], 1)).toEqual([]);
  });

  test("a change without a plan reports no-units for units-format", async () => {
    expect(codes(await planExit(["units-format"]))).toEqual([["no-units", undefined]]);
  });
});

describe("exitIssues for build, review and ship", () => {
  test("Build exit waits for every unit; plan checks do not run", async () => {
    const [form, api] = await planInBuild(h, "form", "api");
    h.workspace.setMerge(CHANGE, "form", { sha: "m-form" });
    await round(h, form!, "form", "green");
    h.workspace.setAncestor("m-form", true);
    h.verify.script({ kind: "unit", unit: "api" }, verifyRun("red"));
    must(await h.service.start(api!, {}));
    const issues = await buildExit();
    expect(codes(issues)).toEqual([["unit-not-done", api]]);
    expect(issues[0]?.message).toContain("running");
    for (const kind of ["review", "ship"] as const) {
      const q = { changeId: CHANGE, phase: { id: kind, kind, checks: PLAN_CHECKS }, iteration: 1 };
      expect(codes(await h.service.exitIssues(q))).toEqual([["unit-not-done", api]]);
    }
  });

  test("A specify phase has no unit issues", async () => {
    await planInBuild(h, "form");
    const q = {
      changeId: CHANGE,
      phase: { id: "define", kind: "specify", checks: [] },
      iteration: 1,
    };
    expect(await h.service.exitIssues(q as never)).toEqual([]);
  });

  test("Rewritten change branch is caught: isAncestor false", async () => {
    const [form] = await planInBuild(h, "form");
    h.workspace.setMerge(CHANGE, "form", { sha: "m-form" });
    await round(h, form!, "form", "green");
    h.workspace.setAncestor("m-form", true);
    expect(await buildExit()).toEqual([]);
    h.workspace.setAncestor("m-form", false);
    expect(codes(await buildExit())).toEqual([["unit-not-merged", form]]);
  });

  test("an isAncestor failure is unit-not-merged naming the failure", async () => {
    const [form] = await planInBuild(h, "form");
    await round(h, form!, "form", "green");
    h.workspace.failWith("git exploded");
    const issues = await buildExit();
    expect(codes(issues)).toEqual([["unit-not-merged", form]]);
    expect(issues[0]?.message).toContain("git exploded");
  });

  test("isAncestor is asked once per done unit only; dropped units are ignored", async () => {
    const [form, api, gone] = await planInBuild(h, "form", "api", "gone");
    await round(h, form!, "form", "green");
    await h.repo().putUnits([{ ...(await h.repo().unitById(gone!))!, dropped: true }]);
    h.workspace.calls.length = 0;
    expect(codes(await buildExit())).toEqual([
      ["unit-not-merged", form],
      ["unit-not-done", api],
    ]);
    expect(h.workspace.calls).toEqual(["isAncestor merge-sha"]);
  });

  test("an unknown change has no issues", async () => {
    expect(await buildExit()).toEqual([]);
  });
});

/** Counts every repository and port call made through the service's deps. */
function counting(deps: UnitsServiceDeps) {
  const calls: string[] = [];
  const wrap = <T extends object>(label: string, target: T): T =>
    new Proxy(target, {
      get(obj, key, receiver) {
        const value: unknown = Reflect.get(obj, key, receiver);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          calls.push(`${label}.${String(key)}`);
          return Reflect.apply(value, obj, args);
        };
      },
    });
  const counted: UnitsServiceDeps = {
    ...deps,
    repos: (db) => wrap<UnitRepository>("repo", deps.repos(db)),
    changes: wrap("changes", deps.changes),
    spec: wrap("spec", deps.spec),
    limits: wrap("limits", deps.limits),
    gates: wrap("gates", deps.gates),
    workspace: wrap("workspace", deps.workspace),
    verify: wrap("verify", deps.verify),
    advisor: wrap("advisor", deps.advisor),
    requests: wrap("requests", deps.requests),
    reviews: wrap("reviews", deps.reviews),
  };
  return { calls, service: createUnitsService(counted) };
}

describe("listUnits", () => {
  test("One call, every unit: same repository and port calls for 1 and 20 units", async () => {
    const callsFor = async (changeId: ChangeId, n: number) => {
      h.setPhase("plan", changeId);
      h.spec.set(changeId, {
        hasDelta: true,
        known: knownSpec(),
        delta: [
          {
            requirementId: REQ_A,
            name: "Login",
            capabilityId: idOf("doc", "c"),
            scenarios: ["ok"],
          },
        ],
        capabilities: 1,
      });
      const names = Array.from({ length: n }, (_, i) => `u${i}`);
      must(await h.service.writePlan(changeId, rawPlan(...names), { actor: "agent" }));
      const { calls, service } = counting(h.deps);
      const view = await service.listUnits(changeId);
      expect(view.units).toHaveLength(n);
      for (const unit of view.units) {
        expect(unit.status).toBe("blocked");
        expect(unit.receipts).toEqual([]);
      }
      expect(view.coverage[0]?.unitIds).toHaveLength(n);
      return calls;
    };
    const one = await callsFor(idOf("change", "one"), 1);
    const twenty = await callsFor(idOf("change", "twenty"), 20);
    expect(twenty).toEqual(one);
    for (const port of ["changes.get", "reviews.ofChange", "verify.list", "spec.of", "limits.of"]) {
      expect(one.filter((c) => c === port).length).toBeLessThanOrEqual(1);
    }
    expect(one.filter((c) => c.startsWith("workspace."))).toEqual([]);
  });

  test("an unknown change is an empty view", async () => {
    expect(await h.service.listUnits(idOf("change", "nope"))).toEqual({
      plan: undefined,
      budget: 5,
      units: [],
      coverage: [],
      gaps: [],
    });
  });

  test("dropped units are listed; base runs include running ones", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form", "api"), { actor: "agent" }));
    h.verify.setList(CHANGE, [baseRun("form"), running("api", idOf("verify-run", "b-api"))]);
    const view = await h.service.listUnits(CHANGE);
    expect(view.units[0]?.baseRun).toMatchObject({ state: "finished" });
    expect(view.units[1]?.baseRun).toEqual({
      state: "running",
      runId: idOf("verify-run", "b-api"),
    });
  });

  test("a unit without a matching base run reads as missing", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    h.verify.setList(CHANGE, [{ ...baseRun("form"), baseSha: "old-head" }]);
    expect((await h.service.listUnits(CHANGE)).units[0]?.baseRun).toEqual({ state: "missing" });
  });

  test("a finished red base run carries its result and no other state", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    h.verify.setList(CHANGE, [baseRun("form")]);
    const run = (await h.service.listUnits(CHANGE)).units[0]?.baseRun;
    expect(run).toMatchObject({ state: "finished", result: { outcome: "red" } });
    expect(run).not.toHaveProperty("outcome");
  });

  test("Open finding of any severity keeps a unit from done", async () => {
    const [api] = await planInBuild(h, "api");
    await round(h, api!, "api", "green");
    expect((await h.service.listUnits(CHANGE)).units[0]?.status).toBe("done");
    h.reviews.set(CHANGE, new Map([[api!, { latestClean: true, openFindings: 1 }]]));
    expect((await h.service.listUnits(CHANGE)).units[0]).toMatchObject({
      status: "reopened",
      reasons: ["open-findings"],
    });
  });

  test("Fix of a finding is a round", async () => {
    const [api] = await planInBuild(h, "api");
    await round(h, api!, "api", "green");
    h.reviews.set(CHANGE, new Map([[api!, { latestClean: false, openFindings: 1 }]]));
    await round(h, api!, "api", "green");
    h.reviews.set(CHANGE, new Map([[api!, { latestClean: true, openFindings: 0 }]]));
    const view = (await h.service.listUnits(CHANGE)).units[0];
    expect(view?.receipts.filter((r) => r.kind === "finish").map((r) => r.round)).toEqual([1, 2]);
    expect(view).toMatchObject({ status: "done", round: 2 });
  });
});

describe("Restart keeps the evidence", () => {
  test("a green unit's plan, lock, unit and receipts are read back by a new service", async () => {
    const [form] = await planInBuild(h, "form");
    await round(h, form!, "form", "green");
    const before = await h.service.listUnits(CHANGE);
    const reopened = openStore<UnitsDb>(h.store.path);
    try {
      await migrateToLatest(reopened, [storeMigrations, unitsMigrations]);
      const service = createUnitsService({
        ...h.deps,
        db: reopened,
        repos: sqliteUnitRepositories,
      });
      const after = await service.listUnits(CHANGE);
      expect(after).toEqual(before);
      expect(after.plan?.lock).toBeDefined();
      expect(after.units[0]).toMatchObject({ id: form as UnitId, status: "done" });
      expect(after.units[0]?.receipts.map((r) => r.kind)).toEqual(["start", "finish"]);
    } finally {
      await reopened.destroy();
    }
  });
});

describe("approved plan", () => {
  test("Approved plan is not checked again", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    const q = {
      changeId: CHANGE,
      phase: {
        id: "plan",
        kind: "plan" as const,
        checks: ["units-format", "verify-red-on-base"],
      },
      iteration: 1,
    };
    expect((await h.service.exitIssues(q)).map((i) => i.code)).toEqual(["base-run-missing"]);
    h.gates.approve(CHANGE, "plan", 1);
    expect(await h.service.exitIssues(q)).toEqual([]);
  });
});

describe("planReview", () => {
  const plan = (checks: readonly string[]) =>
    changeInfo({ phase: { id: "plan", kind: "plan", iteration: 1, checks } });
  const write = async () => {
    must(
      await h.service.writePlan(CHANGE, [rawUnit("store", { files: ["db/migrations/002.ts"] })], {
        actor: "agent",
      }),
    );
  };

  test("names the reasons of the stored plan in its plan phase", async () => {
    expect(await h.service.planReview(CHANGE)).toEqual([]);
    await write();
    expect(await h.service.planReview(CHANGE)).toEqual([
      { code: "data", units: ["store"], message: "store changes data" },
    ]);
  });

  test("applies the checks of the phase and the approval of its iteration to size limits", async () => {
    await write();
    h.spec.set(CHANGE, { hasDelta: true, known: new Map(), delta: [], capabilities: 4 });
    const reasonCodes = async () => (await h.service.planReview(CHANGE)).map((r) => r.code);
    expect(await reasonCodes()).toEqual(["data"]);
    h.setChange(plan(["size-limits"]));
    expect(await reasonCodes()).toEqual(["too-many-capabilities", "data"]);
    h.gates.approve(CHANGE, "plan", 1);
    expect(await reasonCodes()).toEqual(["data"]);
  });

  test("names nothing outside a plan phase", async () => {
    await write();
    h.setPhase("build");
    expect(await h.service.planReview(CHANGE)).toEqual([]);
  });
});
