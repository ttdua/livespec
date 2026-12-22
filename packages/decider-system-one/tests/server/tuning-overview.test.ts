import { RUBRIC_VERSION } from "../../src/domain/rubric.ts";
import { describe, expect, test } from "bun:test";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import { defined } from "../testing/defined.ts";
import { milestoneRecord, sessionRecord } from "../testing/tuning-records.ts";
import { HIGH_HEAVY, LOW_HEAVY, ramp } from "../testing/tuning-windows.ts";
import { quality, tuningKit } from "../testing/tuning-kit.ts";
import type { DeciderStore } from "../../src/server/ports.ts";

function counting(): { store: DeciderStore; reads: () => number } {
  const inner = memoryDeciderStore();
  let n = 0;
  const store = new Proxy(inner, {
    get(target, prop, receiver) {
      const member: unknown = Reflect.get(target, prop, receiver);
      if (typeof member !== "function") return member;
      return (...args: unknown[]) => {
        const name = String(prop);
        if (name.startsWith("list") || name.startsWith("get") || name.startsWith("find")) n++;
        const result: unknown = Reflect.apply(member, target, args);
        return result;
      };
    },
  });
  return { store, reads: () => n };
}

describe("tuning overview", () => {
  test("Overview of a mode", async () => {
    const k = await tuningKit();
    k.quality.set({ ...quality(), byEffort: quality().byEffort.map((g) => ({ ...g, units: 12 })) });
    await k.add("standard", { tier: ramp(0.5, 0.01, 150), effort: HIGH_HEAVY });
    await k.service.step();
    await k.add("standard", { effort: HIGH_HEAVY });
    await k.service.step();
    const base = k.clock.now().getTime();
    await k.store.insertDecision(
      sessionRecord({
        role: "main",
        sessionId: "main-1",
        effortScore: 0.2,
        at: new Date(base + 1000),
      }),
    );
    await k.store.insertDecision(
      milestoneRecord({ sessionId: "main-1", score: 0.8, at: new Date(base + 2000) }),
    );

    const view = await k.service.overview();
    const standard = defined(view.modes.find((m) => m.mode === "standard"));
    expect(standard.windows.tier).toBe(150);
    expect(standard.mix.tier).toMatchObject({
      basic: expect.any(Number),
      broad: expect.any(Number),
    });
    expect(Object.keys(standard.mix.tierByRole)).toEqual(["implementer"]);
    const pending = standard.states.find((s) => s.parameter === "effort-cuts")?.pending;
    expect(pending?.reason).toBe("too few units");
    expect(standard.creationGap).toHaveLength(1);
    expect(standard.creationGap[0]?.rubricVersion).toBe(RUBRIC_VERSION);
    expect(standard.creationGap[0]?.byRole.main).toBeCloseTo(0.6, 9);
    expect(view.quality?.byEffort[0]?.units).toBe(12);
  });

  test("Chat decision counts in the creation gap", async () => {
    const k = await tuningKit();
    const base = k.clock.now().getTime();
    await k.store.insertDecision(
      sessionRecord({
        role: "main",
        sessionId: "main-2",
        effortScore: 0.4,
        at: new Date(base + 1000),
      }),
    );
    await k.store.insertDecision(
      milestoneRecord({ sessionId: "main-2", kind: "chat", score: 1.4, at: new Date(base + 2000) }),
    );
    const view = await k.service.overview();
    const standard = view.modes.find((m) => m.mode === "standard");
    expect(standard?.creationGap[0]?.byRole.main).toBeCloseTo(1.0, 9);
  });

  test("overview of an empty mode", async () => {
    const k = await tuningKit();
    const view = await k.service.overview();
    expect(view.modes.map((m) => m.mode)).toEqual(["budget", "standard", "premium"]);
    const budget = defined(view.modes[0]);
    expect(budget.windows).toEqual({ effort: 0, tier: 0, frontierOffered: 0 });
    expect(budget.tier.frontierMin).toBeUndefined();
    expect(budget.shares).toEqual({ rulesFallback: 0, noop: 0 });
    expect(budget.states).toEqual([]);
  });

  test("Shown metrics do not tune", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: ramp(0, 0.03, 100) });
    const doubled = quality();
    k.quality.set({
      ...doubled,
      byEffort: doubled.byEffort.map((g) => ({
        ...g,
        meanCostNanoUsd: g.key === "xhigh" ? 2000 : 1000,
      })),
    });
    const view = await k.service.overview();
    await k.service.step();
    expect(await k.store.listHistory({ limit: 10 })).toEqual([]);
    expect(view.quality?.byEffort.find((g) => g.key === "xhigh")?.meanCostNanoUsd).toBe(2000);
  });

  test("a failed quality read leaves quality out", async () => {
    const k = await tuningKit();
    k.quality.fail();
    const view = await k.service.overview();
    expect(view.quality).toBeUndefined();
    expect(view.modes).toHaveLength(3);
  });

  test("store reads do not depend on the number of decisions", async () => {
    const readsFor = async (count: number): Promise<number> => {
      const c = counting();
      const k = await tuningKit({ store: c.store });
      await k.add("standard", { effort: ramp(0, 2.9 / count, count) });
      const before = c.reads();
      await k.service.overview();
      return c.reads() - before;
    };
    expect(await readsFor(10)).toBe(await readsFor(1000));
  });
});

describe("tuning overview blocked state", () => {
  test("a cut set inside its cooldown shows blocked", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: LOW_HEAVY });
    await k.service.step();
    await k.add("standard", { effort: ramp(0, 0.001, 40) });
    const view = await k.service.overview();
    const standard = defined(view.modes.find((m) => m.mode === "standard"));
    const cuts = standard.states.find((s) => s.parameter === "effort-cuts");
    expect(cuts?.blocked).toEqual({ reason: "cooldown: 60 samples left" });
  });
});
