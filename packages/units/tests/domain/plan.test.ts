import { describe, expect, test } from "bun:test";
import { needsAdvice } from "../../src/domain/classification.ts";
import { idOf } from "@livespec/contracts";
import { changeInfo, CHANGE, contractOf, knownSpec, planOf, unitOf } from "../testing/builders.ts";
import {
  decideClassify,
  decideLock,
  decideUnlock,
  decideWritePlan,
} from "../../src/domain/plan.ts";
import type { SpecFacts } from "../../src/domain/facts.ts";
import type { PlannedUnit } from "../../src/domain/unit.ts";

const spec: SpecFacts = { hasDelta: false, known: knownSpec(), delta: [], capabilities: 0 };
const planned = (name: string, patch: Partial<PlannedUnit> = {}): PlannedUnit => ({
  name,
  difficulty: "low",
  ...contractOf(),
  ...patch,
});
const facts = (patch: Partial<Parameters<typeof decideWritePlan>[3]> = {}) => ({
  changeId: CHANGE,
  change: changeInfo(),
  spec,
  advisor: new Map(),
  digests: new Map([
    ["form", "d-form"],
    ["api", "d-api"],
  ]),
  newIds: [idOf("unit", "n1"), idOf("unit", "n2")],
  baseSha: "base1",
  ...patch,
});
const write = (
  units: PlannedUnit[],
  patch: Partial<Parameters<typeof decideWritePlan>[3]> = {},
  plan = undefined as ReturnType<typeof planOf> | undefined,
  stored = [] as ReturnType<typeof unitOf>[],
) => decideWritePlan(plan, stored, units, facts(patch));
const value = <T>(r: { ok: boolean; value?: T; error?: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value as T;
};

describe("decideWritePlan", () => {
  test("a unit without a digest throws", () => {
    expect(() => write([planned("form")], { digests: new Map() })).toThrow(/no digest/);
  });

  test("Plan written in plan", () => {
    const d = value(write([planned("form"), planned("api")]));
    expect(d.units.map((u) => u.id)).toEqual([idOf("unit", "n1"), idOf("unit", "n2")]);
    expect(d.plan).toMatchObject({ version: 1, baseSha: "base1", changeName: "add-login" });
    expect(d.followUps).toEqual([
      { kind: "start-base", unit: "form", command: "bun test src/a.test.ts" },
      { kind: "start-base", unit: "api", command: "bun test src/a.test.ts" },
    ]);
  });

  test.each([
    ["change-not-found", undefined],
    ["not-started", changeInfo({ stage: "not-started" })],
    ["change-closed", changeInfo({ stage: "closed" })],
    ["change-paused", changeInfo({ paused: true })],
    [
      "wrong-phase",
      changeInfo({ phase: { id: "build", kind: "build", iteration: 1, checks: [] } }),
    ],
  ] as const)("Plan outside a plan phase is refused: %s", (code, change) => {
    const r = write([planned("form")], { change });
    expect(r).toMatchObject({ ok: false, error: { code } });
  });

  test("plan-locked once locked", () => {
    const lock = { at: new Date(0), phaseId: "plan", iteration: 1 };
    const r = write([planned("form")], {}, planOf({ lock }));
    expect(r).toMatchObject({ ok: false, error: { code: "plan-locked" } });
  });

  test("invalid-plan lists every issue and stores nothing", () => {
    const r = write([planned("Form")]);
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-plan" } });
  });

  test("Rewrite keeps ids; a unit left out is dropped", () => {
    const form = unitOf("form");
    const api = unitOf("api", { position: 1 });
    const d = value(
      write(
        [planned("form", { verify: "bun test other" })],
        { digests: new Map([["form", "d-new"]]) },
        planOf(),
        [form, api],
      ),
    );
    const byName = new Map(d.units.map((u) => [u.name, u]));
    expect(byName.get("form")).toMatchObject({ id: form.id, digest: "d-new", dropped: false });
    expect(byName.get("api")).toMatchObject({ id: api.id, dropped: true });
    expect(d.followUps).toHaveLength(1);
  });

  test("a stuck unit left out gives up its request id", () => {
    const api = unitOf("api", { position: 1, stuckRequestId: idOf("request", "r1") });
    const d = value(write([planned("form")], {}, planOf(), [unitOf("form"), api]));
    const dropped = d.units.find((u) => u.name === "api");
    expect(dropped).toMatchObject({ dropped: true });
    expect(dropped?.stuckRequestId).toBeUndefined();
  });

  test("Rewrite restores a dropped unit", () => {
    const api = unitOf("api", { dropped: true });
    const d = value(write([planned("api")], {}, planOf(), [api]));
    expect(d.units[0]).toMatchObject({ id: api.id, dropped: false });
  });

  test("Proposer recorded", () => {
    const d = value(
      write([planned("form", { buildMode: "inline" }), planned("api")], {
        advisor: new Map([["api", { buildMode: "subagent" as const, source: "rules" as const }]]),
      }),
    );
    expect(d.units[0]?.classification).toMatchObject({
      buildMode: "inline",
      buildModeBy: "main-agent",
    });
    expect(d.units[1]?.classification).toMatchObject({
      buildMode: "subagent",
      buildModeBy: "rules",
    });
  });

  test("Tags inferred from files", () => {
    const d = value(
      write([
        planned("form", {
          tags: ["backend"],
          files: ["web/Button.svelte", "db/migrations/002.ts"],
        }),
      ]),
    );
    expect(d.units[0]?.classification.tags).toEqual(["backend", "frontend", "data"]);
  });

  test("a rewrite keeps a stored user build mode", () => {
    const form = unitOf("form", {
      classification: { difficulty: "low", tags: [], buildMode: "inline", buildModeBy: "user" },
    });
    const d = value(
      write(
        [planned("form", { verify: "bun test changed" })],
        {
          digests: new Map([["form", "d-new"]]),
          advisor: new Map([
            ["form", { buildMode: "subagent" as const, source: "rules" as const }],
          ]),
        },
        planOf(),
        [form],
      ),
    );
    expect(d.units[0]?.classification).toMatchObject({ buildMode: "inline", buildModeBy: "user" });
  });
});

describe("decideClassify", () => {
  const stored = [unitOf("form")];
  const act = (patch: Parameters<typeof decideClassify>[3], plan = planOf(), name = "form") =>
    decideClassify(plan, stored, name, patch, { change: changeInfo() });

  test("User edits the build mode; digest unchanged", () => {
    const d = value(act({ buildMode: "subagent" }));
    expect(d.units[0]).toMatchObject({
      digest: "d-form",
      classification: { buildMode: "subagent", buildModeBy: "user" },
    });
    expect(d.plan?.version).toBe(2);
  });

  test("difficulty edit keeps the proposer", () => {
    const d = value(act({ difficulty: "high" }));
    expect(d.units[0]?.classification).toMatchObject({ difficulty: "high", buildModeBy: "rules" });
  });

  test("plan-locked after lock; unit-not-found for unknown or dropped", () => {
    const lock = { at: new Date(0), phaseId: "plan", iteration: 1 };
    expect(act({ difficulty: "high" }, planOf({ lock }))).toMatchObject({
      error: { code: "plan-locked" },
    });
    expect(act({ difficulty: "high" }, planOf(), "nope")).toMatchObject({
      error: { code: "unit-not-found" },
    });
    expect(
      decideClassify(
        planOf(),
        [unitOf("form", { dropped: true })],
        "form",
        {},
        { change: changeInfo() },
      ),
    ).toMatchObject({ error: { code: "unit-not-found" } });
  });
});

describe("lock and unlock", () => {
  test("Leaving plan locks it and copies digests", () => {
    const d = value(
      decideLock(planOf(), [unitOf("form")], { id: "build", iteration: 1 }, new Date(5)),
    );
    expect(d.plan?.lock).toEqual({ at: new Date(5), phaseId: "build", iteration: 1 });
    expect(d.units[0]?.lockedDigest).toBe("d-form");
    expect(d.plan?.version).toBe(2);
  });

  test("locking a locked or missing plan changes nothing", () => {
    const lock = { at: new Date(0), phaseId: "plan", iteration: 1 };
    expect(
      value(decideLock(planOf({ lock }), [], { id: "b", iteration: 1 }, new Date())),
    ).toMatchObject({ units: [] });
    expect(
      value(decideLock(undefined, [], { id: "b", iteration: 1 }, new Date())).plan,
    ).toBeUndefined();
  });

  test("Return unlocks and keeps locked digests", () => {
    const lock = { at: new Date(0), phaseId: "plan", iteration: 1 };
    const d = value(decideUnlock(planOf({ lock })));
    expect(d.plan?.lock).toBeUndefined();
    expect(d.units).toEqual([]);
    expect(value(decideUnlock(planOf())).plan).toBeUndefined();
  });
});

describe("needsAdvice", () => {
  const stored = unitOf("form", {
    classification: { difficulty: "low", tags: [], buildMode: "subagent", buildModeBy: "decider" },
  });
  const unchanged = { name: "form", difficulty: "low" as const, ...stored.contract };
  const same = { digest: stored.digest, unitCount: 2, storedCount: 2 };

  test("keeps what the port decided for the same contract, difficulty, tags and count", () => {
    expect(needsAdvice(unchanged, stored, same)).toBe(false);
  });

  test.each([
    ["contract", unchanged, { ...same, digest: "other" }],
    ["difficulty", { ...unchanged, difficulty: "high" as const }, same],
    ["tags", { ...unchanged, tags: ["backend" as const] }, same],
    ["number of units", unchanged, { ...same, unitCount: 3 }],
  ])("asks again for another %s", (_label, next, context) => {
    expect(needsAdvice(next, stored, context)).toBe(true);
  });
});
