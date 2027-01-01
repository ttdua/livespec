import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, changeInfo, rawUnit, verifyRun } from "../testing/builders.ts";
import { unitRepo } from "../../src/server/deps.ts";
import { planRevisionInUnit } from "../../src/server/in-unit.ts";
import type { VerifyRunListing } from "../../src/server/ports.ts";
import { must, rawPlan, setupUnits, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupUnits();
});
afterEach(async () => {
  await h.dispose();
});

const write = (raw: unknown) => h.service.writePlan(CHANGE, raw, { actor: "agent" });
const baseCalls = () => h.verify.calls.filter((c) => c.kind === "startBase");

describe("writePlan", () => {
  test("Plan written in plan", async () => {
    h.workspace.setChangeHead("head-1");
    const view = must(await write(rawPlan("form", "api")));
    expect(view.units.map((u) => [u.name, u.id])).toEqual([
      ["form", idOf("unit", "unit-1")],
      ["api", idOf("unit", "unit-2")],
    ]);
    expect(view.plan).toMatchObject({ version: 1, baseSha: "head-1", changeName: "add-login" });
    expect(baseCalls()).toEqual([
      { kind: "startBase", unit: "form", command: "bun test form.test.ts" },
      { kind: "startBase", unit: "api", command: "bun test api.test.ts" },
    ]);
    expect((await h.repo().units(CHANGE)).map((u) => u.name)).toEqual(["form", "api"]);
  });

  test("base runs start after commit, one per unit not dropped", async () => {
    let planAtStart: number | undefined;
    const startBase = h.verify.startBase.bind(h.verify);
    h.verify.startBase = async (req) => {
      planAtStart ??= (await h.repo().plan(CHANGE))?.version;
      return startBase(req);
    };
    must(await write(rawPlan("form", "api")));
    expect(planAtStart).toBe(1);
    h.verify.calls.length = 0;
    must(await write(rawPlan("form")));
    expect(baseCalls().map((c) => c.unit)).toEqual(["form"]);
  });

  test("the advisor decides only units without a build mode and not set by the user", async () => {
    h.advisor.set({ buildMode: "subagent", source: "rules" });
    const view = must(
      await write([
        rawUnit("form", { buildMode: "inline" }),
        rawUnit("api", { verify: "bun test api.test.ts" }),
      ]),
    );
    expect(h.advisor.calls.map((c) => c.unitId)).toEqual([view.units[1]!.id]);
    expect(h.advisor.calls[0]).toMatchObject({ projectId: changeInfo().projectId, unitCount: 2 });
    expect(
      view.units.map((u) => [u.classification.buildMode, u.classification.buildModeBy]),
    ).toEqual([
      ["inline", "main-agent"],
      ["subagent", "rules"],
    ]);
    must(await h.service.classify(CHANGE, "api", { buildMode: "inline" }));
    h.advisor.calls.length = 0;
    must(await write([rawUnit("form"), rawUnit("api", { verify: "bun test api.test.ts" })]));
    expect(h.advisor.calls.map((c) => c.unitId)).toEqual([view.units[0]!.id]);
  });

  test("Rewrite keeps ids and restores a dropped unit", async () => {
    const first = must(await write(rawPlan("form", "api")));
    const second = must(await write([rawUnit("form", { verify: "bun test other.ts" })]));
    const form = second.units.find((u) => u.name === "form");
    expect(form?.id).toBe(first.units[0]!.id);
    expect(form?.digest).not.toBe(first.units[0]!.digest);
    expect(second.units.find((u) => u.name === "api")?.dropped).toBe(true);
    const third = must(await write(rawPlan("form", "api")));
    expect(third.units.find((u) => u.name === "api")).toMatchObject({
      id: first.units[1]!.id,
      dropped: false,
    });
    expect(third.plan?.version).toBe(3);
  });

  test.each([
    ["wrong-phase", () => h.setPhase("build")],
    ["change-not-found", () => h.setChange(changeInfo(), idOf("change", "other"))],
    ["change-paused", () => h.setChange(changeInfo({ paused: true }))],
  ] as const)("refused with %s: nothing stored, nothing started", async (code, arrange) => {
    arrange();
    const changeId = code === "change-not-found" ? idOf("change", "missing") : CHANGE;
    const r = await h.service.writePlan(changeId, rawPlan("form"), { actor: "agent" });
    expect(r).toMatchObject({ ok: false, error: { code } });
    expect(await h.repo().plan(changeId)).toBeUndefined();
    expect(h.verify.calls).toEqual([]);
    expect(h.bus.published).toEqual([]);
  });

  test("an invalid plan is refused with every issue path, before the advisor runs", async () => {
    const r = await write([{ name: "form" }, rawUnit("Bad Name")]);
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-plan" } });
    if (r.ok) throw new Error("expected a refusal");
    const issues = r.error.details?.["issues"];
    expect(Array.isArray(issues) && issues.length).toBeGreaterThan(1);
    expect(h.advisor.calls).toEqual([]);

    const unknown = await write([rawUnit("form", { covers: ["req-zzz"], scenarios: [] })]);
    expect(unknown).toMatchObject({ ok: false, error: { code: "invalid-plan" } });
  });

  test("Removed requirement cannot be covered", async () => {
    // The preview no longer knows the requirement the delta removed (REQ_A of the default unit).
    h.spec.set(CHANGE, { hasDelta: true, known: new Map(), delta: [], capabilities: 1 });
    const r = await write(rawPlan("form"));
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-plan" } });
    if (r.ok) throw new Error("expected a refusal");
    const issues = r.error.details?.["issues"] as { path: string }[];
    expect(issues.map((i) => i.path)).toContain("0.covers.0");
  });

  test("a failing change branch read is workspace-failed", async () => {
    h.workspace.failWith("no clone");
    expect(await write(rawPlan("form"))).toMatchObject({
      ok: false,
      error: { code: "workspace-failed" },
    });
  });
});

describe("versions of a written plan", () => {
  const written = async () => {
    const view = await h.service.listUnits(CHANGE);
    return {
      units: view.units.map((u) => [u.name, u.version]),
      revision: view.plan?.revision,
      revisedAt: view.plan?.revisedAt,
    };
  };

  test("Same plan written again", async () => {
    h.advisor.set({ buildMode: "subagent", source: "decider" });
    must(await write(rawPlan("form", "api")));
    const first = await written();
    h.advisor.set({ buildMode: "inline", source: "rules" });
    h.advisor.calls.length = 0;
    h.clock.advance(1000);
    must(await write(rawPlan("form", "api")));
    expect(h.advisor.calls).toEqual([]);
    expect(await written()).toEqual(first);
    expect(first).toMatchObject({
      units: [
        ["form", 1],
        ["api", 1],
      ],
      revision: 1,
    });
  });

  test("another number of units asks the advisor for all", async () => {
    h.advisor.set({ buildMode: "subagent", source: "decider" });
    must(await write(rawPlan("form", "api")));
    h.advisor.set({ buildMode: "inline", source: "rules" });
    h.advisor.calls.length = 0;
    const view = must(await write(rawPlan("form", "api", "db")));
    expect(h.advisor.calls).toHaveLength(3);
    expect(view.units.map((u) => [u.name, u.version])).toEqual([
      ["form", 2],
      ["api", 2],
      ["db", 1],
    ]);
    expect(view.plan?.revision).toBe(2);
  });

  test("planRevisionInUnit sees a write of its own unit", async () => {
    const read = () => h.deps.requests.transact((uow) => planRevisionInUnit(h.deps, uow, CHANGE));
    expect((await read()).value).toBeUndefined();
    must(await write(rawPlan("form")));
    const inside = await h.deps.requests.transact(async (uow) => {
      const repo = unitRepo(h.deps, uow);
      const plan = (await repo.plan(CHANGE))!;
      await repo.savePlan({ ...plan, version: plan.version + 1, revision: 7 }, plan.version);
      return planRevisionInUnit(h.deps, uow, CHANGE);
    });
    expect(inside.value).toBe(7);
  });
});

describe("classify", () => {
  test("User edits the build mode: user proposer, same digest, one version", async () => {
    const before = must(await write(rawPlan("form")));
    const after = must(await h.service.classify(CHANGE, "form", { buildMode: "subagent" }));
    expect(after.units[0]?.classification).toMatchObject({
      buildMode: "subagent",
      buildModeBy: "user",
    });
    expect(after.units[0]?.digest).toBe(before.units[0]!.digest);
    expect(after.plan?.version).toBe(2);
    expect(h.unitsChanged()).toEqual([1, 2]);
  });

  test("an unknown unit and a locked plan are refused", async () => {
    must(await write(rawPlan("form")));
    expect(await h.service.classify(CHANGE, "nope", { difficulty: "high" })).toMatchObject({
      ok: false,
      error: { code: "unit-not-found" },
    });
    h.setPhase("build");
    await h.service.lock(CHANGE);
    expect(await h.service.classify(CHANGE, "form", { difficulty: "high" })).toMatchObject({
      ok: false,
      error: { code: "plan-locked" },
    });
  });
});

describe("checkBase", () => {
  const listing = (unit: string, patch: Partial<VerifyRunListing> = {}): VerifyRunListing => ({
    runId: idOf("verify-run", `r-${unit}`),
    unit,
    kind: "base",
    baseSha: "change-head",
    command: `bun test ${unit}.test.ts`,
    state: "finished",
    result: verifyRun("red"),
    ...patch,
  });

  test("restarts missing and cannot-run base runs only", async () => {
    must(await write(rawPlan("red", "green", "running", "cannot", "stale", "missing", "gone")));
    must(await write(rawPlan("red", "green", "running", "cannot", "stale", "missing")));
    h.verify.setList(CHANGE, [
      listing("red"),
      listing("green", { result: verifyRun("green") }),
      {
        runId: idOf("verify-run", "r-running"),
        unit: "running",
        kind: "base",
        baseSha: "change-head",
        command: "bun test running.test.ts",
        state: "running",
      },
      listing("cannot", { result: verifyRun("cannot-run", { reason: "not-found" }) }),
      listing("stale", { baseSha: "old-head" }),
      listing("missing", { kind: "unit" }),
    ]);
    h.verify.calls.length = 0;
    await h.service.checkBase(CHANGE);
    expect(baseCalls().map((c) => c.unit)).toEqual(["cannot", "stale", "missing"]);
  });

  test("a change without a plan starts nothing", async () => {
    await h.service.checkBase(CHANGE);
    expect(h.verify.calls).toEqual([]);
  });
});
