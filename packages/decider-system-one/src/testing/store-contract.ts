import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import type { DeciderEntry } from "../domain/entry.ts";
import { EFFORT_SEED, type EffortParameters } from "../domain/effort-params.ts";
import type { DecisionRecord } from "../domain/records.ts";
import { TIER_SEED, type TierParameters } from "../domain/tier-params.ts";
import type { DeciderStore } from "../server/ports.ts";
import { defined } from "./defined.ts";

type Setup = () => Promise<{ store: DeciderStore; dispose: () => Promise<void> }>;

export const CHANGE_A = idOf("change", "change-a");
export const CHANGE_B = idOf("change", "change-b");
export const SESSION_1 = idOf("session", "session-1");
export const SESSION_2 = idOf("session", "session-2");
const PROJECT = idOf("project", "project-1");

export function entryOf(id: string, position: number, overrides: Partial<DeciderEntry> = {}) {
  return {
    id,
    url: `https://${id}.example.com/v1`,
    model: `model-${id}`,
    keyEnv: `KEY_${id.toUpperCase()}`,
    timeoutMs: 5000,
    enabled: true,
    position,
    ...overrides,
  } satisfies DeciderEntry;
}

export function decisionOf(
  id: string,
  overrides: Partial<DecisionRecord> = {},
  at = "2026-12-11T10:00:00.000Z",
): DecisionRecord {
  return {
    id,
    projectId: PROJECT,
    changeId: CHANGE_A,
    kind: "session",
    requestId: `req-${id}`,
    occurredAt: new Date(at),
    entry: "one",
    failedEntries: [],
    answer: { model: "m" },
    reason: "because",
    ...overrides,
  };
}

const params = (mode: EffortParameters["mode"], over: Partial<EffortParameters> = {}) => ({
  ...defined(EFFORT_SEED.find((p) => p.mode === mode)),
  ...over,
});

/** Session decisions of two modes (each with its own session), effort decisions for the latest standard ones. */
async function seedTuning(
  store: DeciderStore,
  n: { standard: number; budget: number; effortsForLatest: number },
): Promise<void> {
  const base = Date.parse("2026-12-01T00:00:00.000Z");
  let tick = 0;
  const at = () => new Date(base + tick++ * 1000).toISOString();
  const add = async (id: string, over: Partial<DecisionRecord>) => {
    const r = await store.insertDecision(decisionOf(id, over, at()));
    if (!r.ok) throw new Error(r.error.message);
  };
  for (let i = 0; i < n.standard; i++) {
    const sessionId = idOf("session", `s-${i}`);
    await add(`std-${i}`, { kind: "session", mode: "standard", role: "implementer", sessionId });
    if (i < n.standard - n.effortsForLatest) continue;
    for (let j = 0; j < 3; j++) {
      await add(`eff-${i}-${j}`, {
        kind: "effort",
        mode: "standard",
        milestoneKind: "phase",
        sessionId,
        milestoneId: `m-${j}`,
      });
    }
  }
  for (let i = 0; i < n.budget; i++) {
    const sessionId = idOf("session", `b-${i}`);
    await add(`bud-${i}`, { kind: "session", mode: "budget", role: "implementer", sessionId });
    await add(`bud-eff-${i}`, { kind: "effort", mode: "budget", sessionId, milestoneId: "m" });
  }
}

export function deciderStoreContract(setup: Setup): void {
  describe("decider store contract", () => {
    let store: DeciderStore;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ store, dispose } = await setup());
    });
    afterEach(() => dispose());

    describe("entries", () => {
      test("insert, list in position order and round trip", async () => {
        const b = entryOf("b", 1, { enabled: false });
        const a = entryOf("a", 0);
        expect(await store.insertEntry(b)).toEqual({ ok: true, value: undefined });
        await store.insertEntry(a);
        expect(await store.listEntries()).toEqual([a, b]);
      });

      test("a duplicate id is entry-exists and leaves the stored entry", async () => {
        await store.insertEntry(entryOf("a", 0));
        const result = await store.insertEntry(entryOf("a", 1, { model: "other" }));
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe("entry-exists");
        expect(await store.listEntries()).toEqual([entryOf("a", 0)]);
      });

      test("saveEntry overwrites the entry", async () => {
        await store.insertEntry(entryOf("a", 0));
        const edited = entryOf("a", 0, { model: "edited", enabled: false, timeoutMs: 1234 });
        await store.saveEntry(edited);
        expect(await store.listEntries()).toEqual([edited]);
      });

      test("removeEntry reports whether a row was removed", async () => {
        await store.insertEntry(entryOf("a", 0));
        expect(await store.removeEntry("a")).toBe(true);
        expect(await store.removeEntry("a")).toBe(false);
        expect(await store.listEntries()).toEqual([]);
      });

      test("reorder sets positions to the index in the list", async () => {
        for (const [i, id] of ["a", "b", "c"].entries()) await store.insertEntry(entryOf(id, i));
        await store.reorder(["c", "a", "b"]);
        const listed = await store.listEntries();
        expect(listed.map((e) => [e.id, e.position])).toEqual([
          ["c", 0],
          ["a", 1],
          ["b", 2],
        ]);
      });

      test("entries at the same position list in insertion order", async () => {
        await store.insertEntry(entryOf("z", 0));
        await store.insertEntry(entryOf("m", 0));
        await store.insertEntry(entryOf("a", 0));
        expect((await store.listEntries()).map((e) => e.id)).toEqual(["z", "m", "a"]);
      });

      test("reads are copies", async () => {
        await store.insertEntry(entryOf("a", 0));
        const listed = await store.listEntries();
        Object.assign(defined(listed[0]), { model: "mutated" });
        expect((await store.listEntries())[0]?.model).toBe("model-a");
      });
    });

    describe("strategy", () => {
      test("defaults to ordered", async () => {
        expect(await store.getStrategy()).toBe("ordered");
      });

      test("set strategy is read back and can change again", async () => {
        await store.setStrategy("round-robin");
        expect(await store.getStrategy()).toBe("round-robin");
        await store.setStrategy("random");
        expect(await store.getStrategy()).toBe("random");
      });
    });

    describe("effort parameters", () => {
      test("nothing is stored before seeding", async () => {
        expect(await store.getParameters("standard")).toBeUndefined();
      });

      test("seed writes the three mode rows", async () => {
        await store.seed();
        for (const mode of ["budget", "standard", "premium"] as const) {
          expect(await store.getParameters(mode)).toEqual(params(mode));
        }
      });

      test("seeding twice keeps edits", async () => {
        await store.seed();
        const edited = params("standard", { mediumMax: 1.5 });
        expect(await store.saveParameters(edited)).toEqual({ ok: true, value: undefined });
        await store.seed();
        expect((await store.getParameters("standard"))?.mediumMax).toBe(1.5);
        expect(await store.getParameters("budget")).toEqual(params("budget"));
      });

      test("seed fills only the missing modes", async () => {
        const edited = params("premium", { highMax: 2.5 });
        await store.saveParameters(edited);
        await store.seed();
        expect(await store.getParameters("premium")).toEqual(edited);
        expect(await store.getParameters("budget")).toEqual(params("budget"));
      });

      test("cuts out of order are refused and the stored values stay", async () => {
        await store.seed();
        const result = await store.saveParameters(
          params("standard", { lowMax: 1.5, mediumMax: 1.2 }),
        );
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe("invalid-parameters");
        expect(await store.getParameters("standard")).toEqual(params("standard"));
      });

      test("invalid parameters are refused before anything is stored", async () => {
        const result = await store.saveParameters(params("budget", { lowerMargin: 2 }));
        expect(result.ok).toBe(false);
        expect(await store.getParameters("budget")).toBeUndefined();
      });
    });

    describe("tier parameters", () => {
      const tierSeed = (mode: TierParameters["mode"]) =>
        defined(TIER_SEED.find((p) => p.mode === mode));

      test("nothing is stored before seeding", async () => {
        expect(await store.getTierParameters("standard")).toBeUndefined();
      });

      test("seed writes the three mode rows, absent cuts staying absent", async () => {
        await store.seed();
        for (const mode of ["budget", "standard", "premium"] as const) {
          expect(await store.getTierParameters(mode)).toEqual(tierSeed(mode));
        }
        expect(await store.getTierParameters("budget")).not.toHaveProperty("frontierMin");
        expect(await store.getTierParameters("premium")).not.toHaveProperty("basicMax");
      });

      test("seeding twice keeps an edited broadMax", async () => {
        await store.seed();
        const edited = { ...tierSeed("standard"), broadMax: 1.7 };
        expect(await store.saveTierParameters(edited)).toEqual({ ok: true, value: undefined });
        await store.seed();
        expect(await store.getTierParameters("standard")).toEqual(edited);
        expect(await store.getTierParameters("budget")).toEqual(tierSeed("budget"));
      });

      test("seed leaves effort and tier rows independent", async () => {
        await store.saveTierParameters({ mode: "budget", broadMax: 1.2 });
        await store.seed();
        expect(await store.getTierParameters("budget")).toEqual({ mode: "budget", broadMax: 1.2 });
        expect(await store.getParameters("budget")).toEqual(params("budget"));
      });

      test("cuts out of order are refused and the stored values stay", async () => {
        await store.seed();
        const result = await store.saveTierParameters({
          ...tierSeed("standard"),
          basicMax: 1.9,
        });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe("invalid-parameters");
        expect(await store.getTierParameters("standard")).toEqual(tierSeed("standard"));
      });

      test("saving replaces absent cuts with none", async () => {
        await store.seed();
        await store.saveTierParameters({ mode: "standard", broadMax: 1.5 });
        expect(await store.getTierParameters("standard")).toEqual({
          mode: "standard",
          broadMax: 1.5,
        });
      });
    });

    describe("session tier records", () => {
      test("a session record with a full tier block and answeredBy round trips", async () => {
        const record = decisionOf("s1", {
          sessionId: SESSION_1,
          answeredBy: "one",
          answer: { model: "m" },
          tier: {
            offeredTiers: ["basic", "broad", "deep", "frontier"],
            tierProbabilities: { basic: 0.1, broad: 0.2, deep: 0.3, frontier: 0.4 },
            tierScore: 2.1,
            cutPoints: { mode: "standard", basicMax: 1, broadMax: 1.6, frontierMin: 2 },
            requested: "frontier",
            used: "deep",
            rule: "tier-down",
            modelProbabilities: [0.7, 0.3],
          },
          effort: {
            probabilities: { low: 0.1, medium: 0.9 },
            score: 1.2,
            params: params("standard"),
            level: "medium",
            noop: false,
          },
        });
        await store.insertDecision(record);
        expect(await store.listDecisions(CHANGE_A)).toEqual([record]);
        expect(await store.findDecisionByMilestone(SESSION_1, "x")).toBeUndefined();
      });

      test("a minimal tier block round trips", async () => {
        const record = decisionOf("s2", {
          tier: {
            offeredTiers: ["basic", "broad", "deep"],
            cutPoints: { mode: "premium", broadMax: 1.36 },
            requested: "broad",
            rule: "cut",
          },
        });
        await store.insertDecision(record);
        expect(await store.listDecisions(CHANGE_A)).toEqual([record]);
      });

      test("a record without tier or answeredBy reads without them", async () => {
        await store.insertDecision(decisionOf("s3"));
        const [read] = await store.listDecisions(CHANGE_A);
        expect(read).not.toHaveProperty("tier");
        expect(read).not.toHaveProperty("answeredBy");
      });
    });

    describe("decisions", () => {
      test("a decision round trips with dates, effort block, failed entries and answer", async () => {
        const record = decisionOf("d1", {
          sessionId: SESSION_1,
          milestoneId: "phase:build",
          kind: "effort",
          entry: "two",
          failedEntries: ["zeta", "alpha", "mid"],
          answer: { effort: "high", nested: { list: [1, "x", null], flag: true } },
          effort: {
            probabilities: { low: 0.1, medium: 0.2, high: 0.6, xhigh: 0.1 },
            score: 1.7,
            params: params("standard"),
            level: "high",
            noop: false,
          },
        });
        expect(await store.insertDecision(record)).toEqual({ ok: true, value: undefined });
        const found = await store.findDecisionByMilestone(SESSION_1, "phase:build");
        expect(found).toEqual(record);
        expect(found?.occurredAt).toBeInstanceOf(Date);
        expect((await store.listDecisions(CHANGE_A))[0]).toEqual(record);
      });

      test("a decision with no optional fields round trips", async () => {
        const record = decisionOf("d1", { entry: "rules", answer: "plain" });
        await store.insertDecision(record);
        expect(await store.listDecisions(CHANGE_A)).toEqual([record]);
      });

      test("an undefined answer stays undefined and a null answer stays null", async () => {
        await store.insertDecision(decisionOf("u", { answer: undefined }));
        await store.insertDecision(decisionOf("n", { answer: null }));
        const [u, n] = await store.listDecisions(CHANGE_A);
        expect(u?.answer).toBeUndefined();
        expect(n?.answer).toBeNull();
      });

      test("an effort block without probabilities or score and with noop round trips", async () => {
        const record = decisionOf("d1", {
          kind: "effort",
          effort: { params: params("budget"), level: "low", noop: true },
        });
        await store.insertDecision(record);
        expect(await store.listDecisions(CHANGE_A)).toEqual([record]);
      });

      test("a second insert for the same session milestone is decision-exists", async () => {
        const first = decisionOf("d1", { sessionId: SESSION_1, milestoneId: "m1" });
        await store.insertDecision(first);
        const second = await store.insertDecision(
          decisionOf("d2", { sessionId: SESSION_1, milestoneId: "m1", entry: "other" }),
        );
        expect(second.ok).toBe(false);
        if (!second.ok) expect(second.error.code).toBe("decision-exists");
        expect(await store.findDecisionByMilestone(SESSION_1, "m1")).toEqual(first);
        expect(await store.listDecisions(CHANGE_A)).toEqual([first]);
      });

      test("the same milestone in another session, or another milestone, is allowed", async () => {
        await store.insertDecision(decisionOf("d1", { sessionId: SESSION_1, milestoneId: "m1" }));
        const other = (s: SessionId, m: string, id: string) =>
          store.insertDecision(decisionOf(id, { sessionId: s, milestoneId: m }));
        expect((await other(SESSION_2, "m1", "d2")).ok).toBe(true);
        expect((await other(SESSION_1, "m2", "d3")).ok).toBe(true);
      });

      test("decisions without a milestone are never deduplicated", async () => {
        expect((await store.insertDecision(decisionOf("d1", { sessionId: SESSION_1 }))).ok).toBe(
          true,
        );
        expect((await store.insertDecision(decisionOf("d2", { sessionId: SESSION_1 }))).ok).toBe(
          true,
        );
      });

      test("a repeated decision id is decision-exists", async () => {
        await store.insertDecision(decisionOf("d1"));
        const again = await store.insertDecision(decisionOf("d1", { reason: "again" }));
        expect(again.ok).toBe(false);
        if (!again.ok) expect(again.error.code).toBe("decision-exists");
      });

      test("findDecisionByMilestone is undefined when none is recorded", async () => {
        expect(await store.findDecisionByMilestone(SESSION_1, "nope")).toBeUndefined();
      });

      test("listDecisions returns only the change's rows in time order, ties by insertion", async () => {
        const at = (s: string) => `2026-12-11T10:00:0${s}.000Z`;
        await store.insertDecision(decisionOf("late", {}, at("5")));
        await store.insertDecision(decisionOf("tie-b", {}, at("2")));
        await store.insertDecision(decisionOf("other", { changeId: CHANGE_B }, at("1")));
        await store.insertDecision(decisionOf("early", {}, at("0")));
        await store.insertDecision(decisionOf("tie-a", {}, at("2")));
        const ids = (await store.listDecisions(CHANGE_A)).map((r) => r.id);
        expect(ids).toEqual(["early", "tie-b", "tie-a", "late"]);
        expect((await store.listDecisions(CHANGE_B)).map((r) => r.id)).toEqual(["other"]);
        expect(await store.listDecisions(idOf("change", "change-none"))).toEqual([]);
      });

      test("tuning decisions with a limit of zero or less are empty", async () => {
        await store.insertDecision(
          decisionOf("d1", { kind: "session", mode: "standard", sessionId: SESSION_1 }),
        );
        expect(await store.listTuningDecisions("standard", 0)).toEqual([]);
        expect(await store.listTuningDecisions("standard", -1)).toEqual([]);
        expect(await store.listTuningDecisions("standard", 1)).toHaveLength(1);
      });

      test("tuning decisions of a mode", async () => {
        await seedTuning(store, { standard: 2000, budget: 10, effortsForLatest: 600 });
        const rows = await store.listTuningDecisions("standard", 500);
        const sessions = rows.filter((r) => r.kind === "session");
        const efforts = rows.filter((r) => r.kind === "effort");
        expect(sessions.map((r) => r.id)).toEqual(
          Array.from({ length: 500 }, (_, i) => `std-${1500 + i}`),
        );
        expect(efforts).toHaveLength(1500);
        expect(efforts.every((r) => r.mode === "standard")).toBe(true);
        expect(rows.every((r) => r.mode !== "budget")).toBe(true);
        const times = rows.map((r) => r.occurredAt.getTime());
        expect(times).toEqual(times.toSorted((a, b) => a - b));
        expect(await store.listTuningDecisions("premium", 500)).toEqual([]);
      });
    });
  });
}
