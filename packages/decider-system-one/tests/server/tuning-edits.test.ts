import { describe, expect, test } from "bun:test";
import { defined } from "../testing/defined.ts";
import { HIGH_HEAVY, LOW_HEAVY, ramp } from "../testing/tuning-windows.ts";
import { quality, tuningKit } from "../testing/tuning-kit.ts";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import type { DeciderStore, TuningWrite } from "../../src/server/ports.ts";

const SEED = {
  mode: "standard",
  lowMax: 0.38,
  mediumMax: 0.98,
  highMax: 1.83,
  lowerMargin: 0.1,
} as const;
/** Far too high scores: the effort anchor of `standard` is broken. */
const DRIFTING = ramp(2.5, 0.004, 120);

async function tunedKit() {
  const k = await tuningKit();
  await k.add("standard", { effort: LOW_HEAVY });
  await k.service.step();
  const [change] = await k.store.listHistory({ limit: 1 });
  return { k, change: defined(change) };
}

function countingCommits(): { store: DeciderStore; commits: TuningWrite[] } {
  const inner = memoryDeciderStore();
  const commits: TuningWrite[] = [];
  return {
    commits,
    store: {
      ...inner,
      commitTuning: async (w) => {
        commits.push(w);
        return inner.commitTuning(w);
      },
    },
  };
}

describe("tuning edits", () => {
  test("Undo restores", async () => {
    const { k, change } = await tunedKit();
    k.clock.advance(1000);
    const undone = await k.service.undo(change.id);
    expect(undone.ok && undone.value).toMatchObject({
      cause: "undo",
      revertsId: change.id,
      to: change.from,
    });
    expect(await k.store.getParameters("standard")).toEqual(SEED);
    await k.add("standard", { effort: LOW_HEAVY.slice(0, 50) });
    await k.service.step();
    expect((await k.store.listHistory({ limit: 1 }))[0]?.cause).toBe("undo");
  });

  test("Undo of an older change", async () => {
    const { k, change } = await tunedKit();
    k.clock.advance(1000);
    expect((await k.service.editEffortParameters({ ...SEED, mediumMax: 1.1 })).ok).toBe(true);
    const before = await k.store.getParameters("standard");
    const r = await k.service.undo(change.id);
    expect(!r.ok && r.error.code).toBe("not-latest");
    expect(await k.store.getParameters("standard")).toEqual(defined(before));
  });

  test("Unknown entry", async () => {
    const k = await tuningKit();
    const r = await k.service.undo("nope");
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("Owner edit starts a cooldown", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: LOW_HEAVY.filter((_, i) => i % 2 === 0) });
    const edited = { ...SEED, mediumMax: 1.1 };
    expect((await k.service.editEffortParameters(edited)).ok).toBe(true);
    await k.add("standard", { effort: LOW_HEAVY.filter((_, i) => i % 2 === 1) });
    await k.service.step();
    expect(await k.store.getParameters("standard")).toEqual(edited);
    const history = await k.store.listHistory({ limit: 10 });
    expect(history.map((e) => [e.parameter, e.cause])).toEqual([["effort-cuts", "user"]]);
  });

  test("Margin edit leaves the cuts free", async () => {
    const k = await tuningKit();
    expect((await k.service.editEffortParameters({ ...SEED, lowerMargin: 0.2 })).ok).toBe(true);
    const history = await k.store.listHistory({ limit: 10 });
    expect(history.map((e) => [e.parameter, e.cause])).toEqual([["lower-margin", "user"]]);
    await k.add("standard", { effort: LOW_HEAVY });
    await k.service.step();
    const [latest] = await k.store.listHistory({ limit: 1 });
    expect(latest).toMatchObject({ parameter: "effort-cuts", cause: "tune" });
  });

  test("Owner edit clears drift", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: DRIFTING });
    await k.service.step();
    const drift = (await k.store.getTuningStates()).find((s) => s.parameter === "effort-cuts");
    expect(drift?.drift).toBeDefined();
    const [entry] = await k.store.listHistory({ limit: 1 });
    expect(entry).toMatchObject({ cause: "drift", applied: false });
    expect(entry?.line).not.toEndWith(" · undo");

    expect((await k.service.editEffortParameters({ ...SEED, mediumMax: 1.1 })).ok).toBe(true);
    const after = (await k.store.getTuningStates()).find((s) => s.parameter === "effort-cuts");
    expect(after?.drift).toBeUndefined();
    expect(after?.lastChangeAt).toEqual(k.clock.now());
  });

  test("margin undo keeps cuts", async () => {
    const { k } = await tunedKit();
    const cuts = defined(await k.store.getParameters("standard"));
    k.clock.advance(1000);
    expect((await k.service.editEffortParameters({ ...cuts, lowerMargin: 0.15 })).ok).toBe(true);
    const [rise] = await k.store.listHistory({ limit: 1 });
    expect(rise?.parameter).toBe("lower-margin");
    const undone = await k.service.undo(defined(rise).id);
    expect(undone.ok).toBe(true);
    expect(await k.store.getParameters("standard")).toEqual({ ...cuts, lowerMargin: 0.1 });
  });

  test("Cuts and margin edited together", async () => {
    const { store, commits } = countingCommits();
    const k = await tuningKit({ store });
    const r = await k.service.editEffortParameters({ ...SEED, mediumMax: 1.1, lowerMargin: 0.2 });
    expect(r.ok).toBe(true);
    expect(commits).toHaveLength(1);
    expect(commits[0]?.entries.map((e) => [e.parameter, e.cause])).toEqual([
      ["effort-cuts", "user"],
      ["lower-margin", "user"],
    ]);
  });

  test("Undo restores an absent cut", async () => {
    const k = await tuningKit();
    const budget = defined(await k.store.getTierParameters("budget"));
    expect(budget.frontierMin).toBeUndefined();
    expect((await k.service.editTierParameters({ ...budget, frontierMin: 2.5 })).ok).toBe(true);
    const [edit] = await k.store.listHistory({ limit: 1 });
    expect((await k.service.undo(defined(edit).id)).ok).toBe(true);
    expect(await k.store.getTierParameters("budget")).toEqual(budget);
  });

  test("Target edit clears drift", async () => {
    const k = await tuningKit();
    await k.add("standard", { effort: DRIFTING });
    await k.service.step();
    const stateOf = async () =>
      (await k.store.getTuningStates()).find((s) => s.parameter === "effort-cuts");
    expect((await stateOf())?.drift).toBeDefined();
    const shares = { low: 10, medium: 30, high: 40, xhigh: 20 };
    expect((await k.service.setTargets({ mode: "standard", kind: "effort", shares })).ok).toBe(
      true,
    );
    expect((await stateOf())?.drift).toBeUndefined();
  });

  test("invalid owner edit stores nothing", async () => {
    const k = await tuningKit();
    const r = await k.service.editEffortParameters({ ...SEED, mediumMax: 0.2 });
    expect(!r.ok && r.error.code).toBe("invalid-parameters");
    expect(await k.store.listHistory({ limit: 10 })).toEqual([]);
  });

  test("history reads newest first, filtered by mode", async () => {
    const { k, change } = await tunedKit();
    expect(await k.service.history({ mode: "standard", limit: 10 })).toEqual([change]);
    expect(await k.service.history({ mode: "budget", limit: 10 })).toEqual([]);
  });
});

describe("undo of a lowering", () => {
  test("makes no wasted quality read", async () => {
    const k = await tuningKit();
    k.quality.set(quality(0.8));
    await k.add("budget", { effort: HIGH_HEAVY });
    await k.service.step();
    await k.add("budget", { effort: HIGH_HEAVY });
    await k.service.step();
    const [lowering] = await k.store.listHistory({ limit: 1 });
    expect(lowering?.cause).toBe("tune");
    k.clock.advance(1000);
    expect((await k.service.undo(defined(lowering).id)).ok).toBe(true);
    const state = (await k.store.getTuningStates()).find((s) => s.parameter === "effort-cuts");
    expect(state?.awaitingCheck).toBeUndefined();
    const before = k.quality.calls.length;
    await k.service.step();
    expect(k.quality.calls.length).toBe(before);
  });
});
