import { describe, expect, test } from "bun:test";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import type { BusEvent, PublishReport } from "@livespec/contracts";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import { HIGH_HEAVY, LOW_HEAVY, ramp } from "../testing/tuning-windows.ts";
import { quality, tuningKit } from "../testing/tuning-kit.ts";
import type { DeciderStore } from "../../src/server/ports.ts";

const SEED_CUTS = { lowMax: 0.38, mediumMax: 0.98, highMax: 1.83 };
/** Effort mix 14/30/36/20: in band at 5 points, out of band at 3. */
const GAP_4 = [
  ...ramp(0, 0.02, 14),
  ...ramp(0.4, 0.01, 30),
  ...ramp(1, 0.02, 36),
  ...ramp(1.9, 0.05, 20),
];
const TIED = Array.from({ length: 120 }, () => 1.1);

describe("tuning step", () => {
  test("Tuning writes through the validated store", async () => {
    const k = await tuningKit();
    await k.add("budget", { effort: TIED });
    await k.service.step();
    expect(await k.store.getParameters("budget")).toMatchObject(SEED_CUTS);
    expect(await k.store.listHistory({ limit: 10 })).toEqual([]);
    expect(k.warnings("tuned cuts refused")).toHaveLength(1);
  });

  test("tied cuts log once", async () => {
    const k = await tuningKit();
    await k.add("budget", { effort: TIED });
    await k.service.step();
    await k.service.step();
    expect(k.warnings("tuned cuts refused")).toHaveLength(1);
  });

  test("Change recorded", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: LOW_HEAVY });
    await k.service.step();
    const history = await k.store.listHistory({ limit: 10 });
    expect(history).toHaveLength(1);
    const [entry] = history;
    expect(entry).toMatchObject({
      parameter: "effort-cuts",
      mode: "standard",
      cause: "tune",
      applied: true,
      from: SEED_CUTS,
    });
    expect(entry?.metrics.distance).toBeGreaterThan(5);
    expect(entry?.metrics.mix).toBeDefined();
    expect(await k.store.getParameters("standard")).toMatchObject(entry?.to ?? {});
  });

  test("Line of an applied change", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: LOW_HEAVY });
    await k.service.step();
    const tuned = (k.bus as InMemoryEventBus).published.filter((e) => e.type === "decider.tuned");
    expect(tuned).toHaveLength(1);
    const line = tuned[0]?.type === "decider.tuned" ? tuned[0].payload.line : "";
    expect(line).toStartWith("decider tune: standard effort-cuts 0.38/0.98/1.83 → ");
    expect(line).toContain("points out of band");
    expect(line).toEndWith(" · undo");
  });

  test("Worse quality reverts", async () => {
    const k = await tuningKit();
    k.quality.set(quality(0.8));
    await k.add("budget", { effort: HIGH_HEAVY });
    await k.service.step();
    expect((await k.store.getTuningStates())[0]?.pending).toBeDefined();

    await k.add("budget", { effort: HIGH_HEAVY });
    await k.service.step();
    const [lowering] = await k.store.listHistory({ limit: 10 });
    expect(lowering).toMatchObject({ cause: "tune", applied: true });
    expect(lowering?.metrics.guard?.pairs.length).toBeGreaterThan(0);

    k.quality.set(quality(0.66));
    await k.add("budget", { effort: HIGH_HEAVY });
    await k.service.step();
    const [revert] = await k.store.listHistory({ limit: 10 });
    expect(revert).toMatchObject({ cause: "revert", revertsId: lowering?.id, to: SEED_CUTS });
    expect(await k.store.getParameters("budget")).toMatchObject(SEED_CUTS);
    expect(k.quality.calls.at(-1)?.from).toEqual(lowering?.at ?? new Date(0));

    await k.add("budget", { effort: HIGH_HEAVY.slice(0, 50) });
    await k.service.step();
    expect((await k.store.listHistory({ limit: 10 }))[0]?.id).toBe(revert?.id);
  });

  test("Policy set", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: GAP_4 });
    await k.service.step();
    expect(await k.store.listHistory({ limit: 10 })).toEqual([]);
    const policy = await k.store.getPolicy();
    expect((await k.service.setPolicy({ ...policy, band: 3 })).ok).toBe(true);
    await k.service.step();
    expect(await k.store.listHistory({ limit: 10 })).toHaveLength(1);
  });

  test("Target edit lifts the cooldown", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: LOW_HEAVY });
    await k.service.step();
    await k.add("standard", { effort: ramp(0, 0.001, 20) });
    await k.service.step();
    expect(await k.store.listHistory({ limit: 10 })).toHaveLength(1);

    k.clock.advance(1000);
    const target = { low: 12, medium: 28, high: 40, xhigh: 20 };
    expect(
      (await k.service.setTargets({ mode: "standard", kind: "effort", shares: target })).ok,
    ).toBe(true);
    await k.service.step();
    const history = await k.store.listHistory({ limit: 10 });
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ parameter: "effort-cuts", mode: "standard", cause: "tune" });
  });

  test("failing bus does not fail the step", async () => {
    class FailingBus extends InMemoryEventBus {
      override publish(_events: readonly BusEvent[]): Promise<PublishReport> {
        return Promise.reject(new Error("bus down"));
      }
    }
    const k = await tuningKit({ bus: new FailingBus() });
    await k.add("standard", { effort: LOW_HEAVY });
    await k.service.step();
    expect(await k.store.listHistory({ limit: 10 })).toHaveLength(1);
    expect(k.warnings("event publish failed")).toHaveLength(1);
  });

  test("mode without parameters is skipped", async () => {
    const inner = memoryDeciderStore();
    const listed: string[] = [];
    const store: DeciderStore = {
      ...inner,
      getParameters: async (mode) => (mode === "budget" ? undefined : inner.getParameters(mode)),
      listTuningDecisions: async (mode, limit) => {
        listed.push(mode);
        return inner.listTuningDecisions(mode, limit);
      },
    };
    const k = await tuningKit({ store });
    await k.add("budget", { effort: LOW_HEAVY });
    await k.service.step();
    expect(listed).toEqual(["standard", "premium"]);
    expect(await k.store.listHistory({ limit: 10 })).toEqual([]);
  });
});
