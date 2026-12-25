import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import type { DeciderEntry } from "../../src/domain/entry.ts";
import { EFFORT_SEED, type EffortParameters } from "../../src/domain/effort-params.ts";
import type { DecisionRecord } from "../../src/domain/records.ts";
import { TIER_SEED, type TierParameters } from "../../src/domain/tier-params.ts";
import { POLICY_SEED } from "../../src/domain/tuning/policy.ts";
import { tierSamples } from "../../src/domain/tuning/samples.ts";
import type { TargetMix, TuningHistoryEntry, TuningState } from "../../src/domain/tuning/types.ts";
import type { DeciderStore } from "../../src/server/ports.ts";
import { defined } from "./defined.ts";
import { milestoneRecord, sessionRecord, type SessionOptions } from "./tuning-records.ts";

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
        sessionId,
        triggers: [{ kind: "phase", id: `m-${j}` }],
      });
    }
  }
  for (let i = 0; i < n.budget; i++) {
    const sessionId = idOf("session", `b-${i}`);
    await add(`bud-${i}`, { kind: "session", mode: "budget", role: "implementer", sessionId });
    await add(`bud-eff-${i}`, {
      kind: "effort",
      mode: "budget",
      sessionId,
      triggers: [{ kind: "gate", id: "m" }],
    });
  }
}

export function historyOf(
  id: string,
  over: Partial<TuningHistoryEntry> = {},
  at = "2026-12-12T10:00:00.000Z",
): TuningHistoryEntry {
  return {
    id,
    parameter: "effort-cuts",
    mode: "standard",
    cause: "tune",
    applied: true,
    from: { lowMax: 0.38, mediumMax: 0.98, highMax: 1.83 },
    to: { lowMax: 0.32, mediumMax: 0.9, highMax: 1.75 },
    at: new Date(at),
    metrics: { distance: 12, mix: { low: 8 }, reason: "raising spending" },
    line: `line ${id}`,
    ...over,
  };
}

const effortMix = (
  mode: TargetMix["mode"],
  shares: [number, number, number, number],
): TargetMix => ({
  mode,
  kind: "effort",
  shares: { low: shares[0], medium: shares[1], high: shares[2], xhigh: shares[3] },
  setAt: new Date("2026-12-12T00:00:00.000Z"),
});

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
      });

      test("a session record with rule tier-up round trips", async () => {
        const record = decisionOf("s3", {
          tier: {
            offeredTiers: ["basic", "broad", "deep"],
            cutPoints: { mode: "standard", broadMax: 1.6 },
            requested: "basic",
            used: "broad",
            rule: "tier-up",
          },
        });
        await store.insertDecision(record);
        expect(await store.listDecisions(CHANGE_A)).toEqual([record]);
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
          triggers: [{ kind: "phase", id: "phase:build" }],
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
        const found = (await store.findDecisionsByTriggers(SESSION_1, ["phase:build"])).latest;
        expect(found).toEqual(record);
        expect(found?.occurredAt).toBeInstanceOf(Date);
        expect((await store.listDecisions(CHANGE_A))[0]).toEqual(record);
      });

      test("a decision keeps its rubric version and brief length", async () => {
        const record = decisionOf("d1", { rubricVersion: 1, briefChars: 812 });
        await store.insertDecision(record);
        expect(await store.listDecisions(CHANGE_A)).toEqual([record]);
      });

      test("a decision without them reads both absent", async () => {
        await store.insertDecision(decisionOf("d1"));
        const [found] = await store.listDecisions(CHANGE_A);
        expect(found?.rubricVersion).toBeUndefined();
        expect(found?.briefChars).toBeUndefined();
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

      test("a risk block with and without a floor round trips and its absence stays absent", async () => {
        const withFloor = decisionOf("r1", {
          kind: "effort",
          effort: {
            params: params("budget"),
            level: "high",
            noop: false,
            risk: {
              signals: ["migration"],
              probabilities: { irreversible: 0.4 },
              threshold: 0.7,
              floor: { from: "low", cause: "signal" },
            },
          },
        });
        const noFloor = decisionOf("r2", {
          kind: "session",
          effort: {
            params: params("budget"),
            level: "low",
            noop: false,
            risk: { signals: [], threshold: 0.7 },
          },
        });
        const legacy = decisionOf("r3", {
          kind: "effort",
          effort: { params: params("budget"), level: "low", noop: false },
        });
        const answerFloor = decisionOf("r4", {
          kind: "effort",
          effort: {
            params: params("budget"),
            level: "high",
            noop: false,
            risk: {
              signals: [],
              probabilities: { irreversible: 0.2, security: 0.9 },
              threshold: 0.7,
              floor: { from: "medium", cause: "answer" },
            },
          },
        });
        await store.insertDecision(withFloor);
        await store.insertDecision(noFloor);
        await store.insertDecision(legacy);
        await store.insertDecision(answerFloor);
        const read = await store.listDecisions(CHANGE_A);
        expect(read).toEqual([withFloor, noFloor, legacy, answerFloor]);
        expect(read[2]?.effort).not.toHaveProperty("risk");
      });

      test("an effort record with two triggers round trips in trigger order", async () => {
        const record = decisionOf("d1", {
          sessionId: SESSION_1,
          kind: "effort",
          triggers: [
            { kind: "chat", id: "t-b" },
            { kind: "ci-failed", id: "t-a" },
          ],
        });
        await store.insertDecision(record);
        expect(await store.listDecisions(CHANGE_A)).toEqual([record]);
        const found = await store.findDecisionsByTriggers(SESSION_1, ["t-a"]);
        expect(found.latest).toEqual(record);
      });

      test("a second record reusing one trigger id of the session is decision-exists and stores nothing", async () => {
        const first = decisionOf("d1", {
          sessionId: SESSION_1,
          triggers: [{ kind: "gate", id: "m1" }],
        });
        await store.insertDecision(first);
        const second = await store.insertDecision(
          decisionOf("d2", {
            sessionId: SESSION_1,
            triggers: [
              { kind: "chat", id: "fresh" },
              { kind: "gate", id: "m1" },
            ],
          }),
        );
        expect(second.ok).toBe(false);
        if (!second.ok) expect(second.error.code).toBe("decision-exists");
        const found = await store.findDecisionsByTriggers(SESSION_1, ["m1", "fresh"]);
        expect(found.latest).toEqual(first);
        expect([...found.decided]).toEqual(["m1"]);
        expect(await store.listDecisions(CHANGE_A)).toEqual([first]);
      });

      test("a record repeating one trigger id is decision-exists and stores nothing", async () => {
        const result = await store.insertDecision(
          decisionOf("d1", {
            sessionId: SESSION_1,
            triggers: [
              { kind: "chat", id: "dup" },
              { kind: "chat", id: "dup" },
            ],
          }),
        );
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe("decision-exists");
        expect(await store.listDecisions(CHANGE_A)).toEqual([]);
      });

      test("the same trigger id in two sessions is allowed", async () => {
        const at = (id: string, s: SessionId) =>
          store.insertDecision(
            decisionOf(id, { sessionId: s, triggers: [{ kind: "gate", id: "m1" }] }),
          );
        expect((await at("d1", SESSION_1)).ok).toBe(true);
        expect((await at("d2", SESSION_2)).ok).toBe(true);
      });

      test("findDecisionsByTriggers returns the latest decision and the decided ids", async () => {
        const one = decisionOf(
          "d1",
          { sessionId: SESSION_1, triggers: [{ kind: "gate", id: "a" }] },
          "2026-12-11T10:00:01.000Z",
        );
        const two = decisionOf(
          "d2",
          {
            sessionId: SESSION_1,
            triggers: [
              { kind: "chat", id: "b" },
              { kind: "chat", id: "c" },
            ],
          },
          "2026-12-11T10:00:02.000Z",
        );
        await store.insertDecision(one);
        await store.insertDecision(two);
        const found = await store.findDecisionsByTriggers(SESSION_1, ["a", "c", "zzz"]);
        expect(found.latest).toEqual(two);
        expect([...found.decided].toSorted()).toEqual(["a", "c"]);
      });

      test("unknown ids give no latest and an empty set", async () => {
        const found = await store.findDecisionsByTriggers(SESSION_1, ["nope"]);
        expect(found.latest).toBeUndefined();
        expect(found.decided.size).toBe(0);
        expect((await store.findDecisionsByTriggers(SESSION_1, [])).decided.size).toBe(0);
      });

      test("decisions without triggers are never deduplicated", async () => {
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

      describe("records of a session", () => {
        const effortAt = (i: number, sessionId = SESSION_1) =>
          decisionOf(
            `e${sessionId}-${i}`,
            {
              kind: "effort",
              mode: "standard",
              sessionId,
              triggers: [{ kind: "gate", id: `m${sessionId}-${i}` }],
            },
            new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString(),
          );

        test("session decision and efforts of one session", async () => {
          await store.insertDecision(
            decisionOf("s1", { kind: "session", sessionId: SESSION_1 }, "2026-12-01T09:00:00.000Z"),
          );
          await store.insertDecision(
            decisionOf("s2", { kind: "session", sessionId: SESSION_2 }, "2026-12-01T09:00:00.000Z"),
          );
          for (const i of [2, 0, 1]) await store.insertDecision(effortAt(i));
          await store.insertDecision(effortAt(0, SESSION_2));
          const read = await store.sessionRecords(SESSION_1, 20);
          expect(read.session?.id).toBe("s1");
          expect(read.efforts.map((r) => r.id)).toEqual([0, 1, 2].map((i) => `e${SESSION_1}-${i}`));
          expect(read.truncated).toBe(false);
        });

        test("the later session decision wins", async () => {
          await store.insertDecision(
            decisionOf(
              "s-old",
              { kind: "session", sessionId: SESSION_1 },
              "2026-12-01T09:00:00.000Z",
            ),
          );
          await store.insertDecision(
            decisionOf(
              "s-new",
              { kind: "session", sessionId: SESSION_1 },
              "2026-12-01T09:30:00.000Z",
            ),
          );
          expect((await store.sessionRecords(SESSION_1, 20)).session?.id).toBe("s-new");
        });

        test("more than the limit gives the latest in time order, marked as cut", async () => {
          for (let i = 0; i < 25; i++) await store.insertDecision(effortAt(i));
          const read = await store.sessionRecords(SESSION_1, 20);
          expect(read.session).toBeUndefined();
          expect(read.efforts.map((r) => r.id)).toEqual(
            Array.from({ length: 20 }, (_, i) => `e${SESSION_1}-${i + 5}`),
          );
          expect(read.efforts[0]?.triggers).toEqual([{ kind: "gate", id: `m${SESSION_1}-5` }]);
          expect(read.truncated).toBe(true);
        });

        test("an unknown session reads empty", async () => {
          expect(await store.sessionRecords(SESSION_2, 20)).toEqual({
            efforts: [],
            truncated: false,
          });
        });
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

    describe("tuning window", () => {
      const add = async (r: DecisionRecord): Promise<DecisionRecord> => {
        const stored = await store.insertDecision(r);
        if (!stored.ok) throw new Error(stored.error.message);
        return r;
      };
      const launch = (o: SessionOptions = {}) => add(sessionRecord({ tierScore: 1, ...o }));
      const refusal = (o: SessionOptions = {}) => launch({ refused: true, ...o });
      const idsIn = async (limit: number) =>
        (await store.listTuningDecisions("standard", limit)).map((r) => r.id);

      test("newer refusals of other sessions do not push samples out", async () => {
        const chosen = [await launch(), await launch()];
        const refused = [await refusal(), await refusal(), await refusal()];
        const rows = await store.listTuningDecisions("standard", 2);
        expect(tierSamples(rows, 2)).toHaveLength(2);
        expect(rows.map((r) => r.id)).toEqual([...chosen, ...refused].map((r) => r.id));
      });

      test("a session decided again counts as one launch", async () => {
        const older = await launch({ sessionId: "older" });
        const effort = await add(milestoneRecord({ sessionId: "older" }));
        await launch({ sessionId: "repeated" });
        await launch({ sessionId: "repeated" });
        const latest = await launch({ sessionId: "repeated" });
        const rows = await store.listTuningDecisions("standard", 2);
        expect(rows.map((r) => r.id)).toContain(older.id);
        expect(rows.map((r) => r.id)).toContain(effort.id);
        expect(tierSamples(rows, 2)).toHaveLength(2);
        expect(await idsIn(1)).toEqual([latest.id]);
      });

      test("fewer launches than the limit give every session decision of the mode", async () => {
        const first = await refusal();
        const chosen = await launch();
        const last = await refusal();
        await launch({ mode: "budget" });
        await refusal({ mode: "budget" });
        expect(await idsIn(5)).toEqual([first.id, chosen.id, last.id]);
      });

      test("ties on time keep insertion order at the boundary", async () => {
        const at = new Date("2026-12-11T10:00:00.000Z");
        await launch({ at });
        await refusal({ at });
        const oldest = await launch({ at });
        const between = await refusal({ at });
        const newest = await launch({ at });
        expect(await idsIn(2)).toEqual([oldest.id, between.id, newest.id]);
      });

      test("a tie places a repeated session at its latest decision", async () => {
        const at = new Date("2026-12-11T10:00:00.000Z");
        await launch({ sessionId: "repeated", at });
        await launch({ at });
        const latest = await launch({ sessionId: "repeated", at });
        expect(await idsIn(1)).toEqual([latest.id]);
      });

      test("a decision without a session or an answer is its own launch", async () => {
        const at = (s: number) => `2026-12-11T10:00:0${s}.000Z`;
        const of = (id: string, over: Partial<DecisionRecord>, s: number) =>
          add(decisionOf(id, { mode: "standard", ...over }, at(s)));
        await of("oldest", {}, 0);
        await of("unanswered", { answer: undefined }, 1);
        await of("sessionless", {}, 2);
        await of("refused", { answer: null }, 3);
        expect(await idsIn(2)).toEqual(["unanswered", "sessionless", "refused"]);
      });
    });

    describe("tuning data", () => {
      test("Seed targets", async () => {
        await store.seed();
        const targets = await store.getTargets();
        expect(targets).toHaveLength(6);
        const shares = (mode: string, kind: string) =>
          targets.find((t) => t.mode === mode && t.kind === kind)?.shares;
        for (const mode of ["budget", "standard", "premium"]) {
          expect(shares(mode, "effort")).toEqual({ low: 10, medium: 30, high: 40, xhigh: 20 });
        }
        expect(shares("budget", "tier")).toEqual({ basic: 50, broad: 40, deep: 10, frontier: 0 });
        expect(shares("standard", "tier")).toEqual({ basic: 20, broad: 53, deep: 26, frontier: 1 });
        expect(shares("premium", "tier")).toEqual({ basic: 0, broad: 50, deep: 47, frontier: 3 });
      });

      test("nothing is stored before seeding but the policy reads as the seed", async () => {
        expect(await store.getTargets()).toEqual([]);
        expect(await store.getPolicy()).toEqual(POLICY_SEED);
      });

      test("Seed policy", async () => {
        await store.seed();
        expect(await store.getPolicy()).toEqual(POLICY_SEED);
      });

      test("Seeding keeps an edited mix and policy", async () => {
        await store.seed();
        const edited = effortMix("budget", [20, 30, 30, 20]);
        expect((await store.saveTargets(edited)).ok).toBe(true);
        expect((await store.savePolicy({ ...POLICY_SEED, window: 300 })).ok).toBe(true);
        await store.seed();
        const found = (await store.getTargets()).find(
          (t) => t.mode === "budget" && t.kind === "effort",
        );
        expect(found).toEqual(edited);
        expect((await store.getPolicy()).window).toBe(300);
      });

      test("Mix not summing to 100", async () => {
        await store.seed();
        const before = await store.getTargets();
        const r = await store.saveTargets(effortMix("budget", [10, 30, 40, 30]));
        expect(!r.ok && r.error.code).toBe("invalid-targets");
        expect(await store.getTargets()).toEqual(before);
      });

      test("Policy refused", async () => {
        await store.seed();
        const r = await store.savePolicy({ ...POLICY_SEED, minWindow: 600 });
        expect(!r.ok && r.error.code).toBe("invalid-policy");
        expect(await store.getPolicy()).toEqual(POLICY_SEED);
      });

      test("Seeding keeps tuned values", async () => {
        await store.seed();
        const base = defined(await store.getParameters("standard"));
        const tuned = { ...base, highMax: 1.9 };
        const r = await store.commitTuning({ effort: tuned, entries: [], states: [] });
        expect(r.ok).toBe(true);
        await store.seed();
        expect((await store.getParameters("standard"))?.highMax).toBe(1.9);
      });

      test("history is newest first, filtered by mode and parameter, with a limit", async () => {
        const t = (n: number) => `2026-12-12T10:00:0${n}.000Z`;
        await store.commitTuning({
          entries: [
            historyOf("h1", {}, t(1)),
            historyOf("h2", { mode: "budget" }, t(2)),
            historyOf(
              "h3",
              { parameter: "lower-margin", from: { lowerMargin: 0 }, to: { lowerMargin: 0.05 } },
              t(3),
            ),
            historyOf("h4", { cause: "revert", applied: false, revertsId: "h1" }, t(4)),
          ],
          states: [],
        });
        const ids = async (q: Parameters<DeciderStore["listHistory"]>[0]) =>
          (await store.listHistory(q)).map((e) => e.id);
        expect(await ids({ limit: 10 })).toEqual(["h4", "h3", "h2", "h1"]);
        expect(await ids({ mode: "standard", limit: 10 })).toEqual(["h4", "h3", "h1"]);
        expect(await ids({ parameter: "effort-cuts", limit: 10 })).toEqual(["h4", "h2", "h1"]);
        expect(await ids({ mode: "standard", parameter: "effort-cuts", limit: 1 })).toEqual(["h4"]);
        expect(await store.findHistory("h4")).toEqual(
          historyOf("h4", { cause: "revert", applied: false, revertsId: "h1" }, t(4)),
        );
        expect(await store.findHistory("nope")).toBeUndefined();
      });

      test("commitTuning writes parameters, history and states in one go", async () => {
        await store.seed();
        const effort = { ...defined(await store.getParameters("standard")), lowMax: 0.3 };
        const tier = { ...defined(await store.getTierParameters("standard")), broadMax: 1.1 };
        const state: TuningState = {
          parameter: "effort-cuts",
          mode: "standard",
          lastChangeAt: new Date("2026-12-12T10:00:00.000Z"),
          pending: { at: new Date("2026-12-12T09:00:00.000Z"), reason: "too few units" },
          awaitingCheck: { entryId: "h1", at: new Date("2026-12-12T10:00:00.000Z") },
          rejectedMargin: 0.1,
        };
        const drift: TuningState = {
          parameter: "tier-cuts",
          mode: "standard",
          drift: { reason: "stuck" },
          lastRefused: "x",
        };
        const r = await store.commitTuning({
          effort,
          tier,
          entries: [historyOf("h1")],
          states: [state, drift],
        });
        expect(r.ok).toBe(true);
        expect(await store.getParameters("standard")).toEqual(effort);
        expect(await store.getTierParameters("standard")).toEqual(tier);
        expect(await store.findHistory("h1")).toEqual(historyOf("h1"));
        expect(await store.getTuningStates()).toEqual(expect.arrayContaining([state, drift]));
        const updated = { ...state, pending: undefined, lastRefused: "later" };
        const { pending: _, ...rest } = updated;
        await store.commitTuning({ entries: [], states: [rest] });
        const states = await store.getTuningStates();
        expect(states).toHaveLength(2);
        expect(states).toContainEqual(rest);
      });

      test("commitTuning is atomic", async () => {
        await store.seed();
        const before = defined(await store.getParameters("standard"));
        const tierBefore = defined(await store.getTierParameters("standard"));
        const r = await store.commitTuning({
          effort: { ...before, lowMax: 5 },
          tier: { ...tierBefore, broadMax: 1.1 },
          entries: [historyOf("h1")],
          states: [{ parameter: "effort-cuts", mode: "standard", drift: { reason: "x" } }],
        });
        expect(!r.ok && r.error.code).toBe("invalid-parameters");
        expect(await store.getParameters("standard")).toEqual(before);
        expect(await store.getTierParameters("standard")).toEqual(tierBefore);
        expect(await store.listHistory({ limit: 10 })).toEqual([]);
        expect(await store.getTuningStates()).toEqual([]);
      });

      test("an invalid tier alone writes nothing either", async () => {
        await store.seed();
        const tierBefore = defined(await store.getTierParameters("standard"));
        const r = await store.commitTuning({
          tier: { ...tierBefore, broadMax: -1 },
          entries: [historyOf("h1")],
          states: [],
        });
        expect(!r.ok && r.error.code).toBe("invalid-parameters");
        expect(await store.listHistory({ limit: 10 })).toEqual([]);
      });
    });
  });
}
