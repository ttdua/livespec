import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok, type UnitId } from "@livespec/contracts";
import { bump, decision, noChange } from "../../src/domain/decision.ts";
import { lastSeq } from "../../src/domain/status.ts";
import type { Receipt } from "../../src/domain/unit.ts";
import { sqliteUnitRepositories } from "../../src/store/index.ts";
import { CHANGE, changeInfo, verifyRun } from "../testing/builders.ts";
import type { UnitsDb } from "../../src/server/deps.ts";
import type { ChangeFacts } from "../../src/server/ports.ts";
import {
  MAX_PLAIN_REDECIDES,
  MAX_RECORD_REDECIDES,
  plainDecision,
  runEffect,
  runPlain,
  type EffectCommand,
  type EffectState,
} from "../../src/server/run-command.ts";
import { must, rawPlan, setupUnits, type Harness } from "./test-support.ts";
import type { Kysely } from "kysely";

/** Bumps the stored plan version behind the runner's back. */
async function bumpBehind(db: Kysely<UnitsDb>): Promise<void> {
  const row = await db
    .selectFrom("unit_plan")
    .select("version")
    .where("change_id", "=", CHANGE)
    .executeTakeFirstOrThrow();
  await db
    .updateTable("unit_plan")
    .set({ version: row.version + 1 })
    .where("change_id", "=", CHANGE)
    .execute();
}

const startReceipt = (state: EffectState, unitId: UnitId, at: Date): Receipt => {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) throw new Error("unit gone");
  return {
    unitId,
    seq: lastSeq(state.receipts.filter((r) => r.unitId === unitId)) + 1,
    kind: "start",
    digest: unit.digest,
    sha: "head",
    run: verifyRun("red"),
    outcome: "red",
    actor: "agent",
    at,
  };
};

/** A stand-in for `start` until Task 6: refuses a running unit, records a start receipt. */
function stubStart(
  h: Harness,
  hooks: { effects?: () => Promise<void> } = {},
): EffectCommand<UnitId, string, undefined, Receipt> & {
  effectCalls: number;
  recordCalls: number;
} {
  const cmd = {
    name: "start",
    effectCalls: 0,
    recordCalls: 0,
    pre: (state: EffectState) => {
      if (!state.unit) return err(domainError("unit-not-found" as const, "no unit"));
      const last = state.receipts.filter((r) => r.unitId === state.unit?.id).at(-1);
      if (last?.kind === "start") return err(domainError("unit-running" as const, "running"));
      return ok(state.unit.id);
    },
    effects: async () => {
      cmd.effectCalls += 1;
      await hooks.effects?.();
      return "head";
    },
    recordFacts: async () => undefined,
    record: (state: EffectState, unitId: UnitId) => {
      cmd.recordCalls += 1;
      if (!state.plan) return err(domainError("plan-not-locked" as const, "no plan"));
      const receipt = startReceipt(state, unitId, h.clock.now());
      return ok({
        change: decision({ plan: bump(state.plan), receipts: [receipt] }),
        value: receipt,
      });
    },
  };
  return cmd;
}

let h: Harness;

async function planAndLock(): Promise<UnitId> {
  const { view } = must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
  h.setPhase("build");
  await h.service.lock(CHANGE);
  const id = view.units[0]?.id;
  if (!id) throw new Error("no unit");
  return id;
}

describe("runPlain", () => {
  afterEach(async () => {
    await h.dispose();
  });

  test("gathers outside the unit: a ChangeFacts reading the store does not deadlock", async () => {
    const reading = (db: Kysely<UnitsDb>): ChangeFacts => ({
      get: async () => {
        await sqliteUnitRepositories(db).plan(CHANGE);
        return changeInfo();
      },
    });
    h = await setupUnits({ changes: reading });
    const { view } = must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    expect(view.plan?.version).toBe(1);
  }, 5000);

  test("a lost version is re-decided exactly once; a second loss throws", async () => {
    h = await setupUnits();
    await planAndLock();
    expect(MAX_PLAIN_REDECIDES).toBe(1);
    let gathers = 0;
    let decides = 0;
    const once = await runPlain(h.deps, CHANGE, {
      name: "probe",
      gather: async () => {
        gathers += 1;
        if (gathers === 1) await bumpBehind(h.store.db);
        return ok(undefined);
      },
      decide: (state) => {
        decides += 1;
        if (!state.plan) throw new Error("no plan");
        return plainDecision(ok(decision({ plan: bump(state.plan) })));
      },
    });
    expect(once.ok).toBe(true);
    expect([gathers, decides]).toEqual([2, 1]);

    const always = runPlain(h.deps, CHANGE, {
      name: "probe",
      gather: async () => {
        await bumpBehind(h.store.db);
        return ok(undefined);
      },
      decide: () => plainDecision(noChange()),
    });
    await expect(always).rejects.toThrow("kept changing");
  });

  test("a refusal and a rollback publish nothing and keep the version", async () => {
    h = await setupUnits();
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    const published = h.bus.published.length;
    h.setPhase("build");
    expect(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" })).toMatchObject({
      ok: false,
      error: { code: "wrong-phase" },
    });
    const rollback = runPlain(h.deps, CHANGE, {
      name: "probe",
      gather: async () => ok(undefined),
      decide: (state) => {
        if (!state.plan) throw new Error("no plan");
        const ghost = {
          ...startReceipt({ ...state, unit: state.units[0] }, state.units[0]!.id, h.clock.now()),
          unitId: idOf("unit", "ghost"),
        };
        return plainDecision(ok(decision({ plan: bump(state.plan), receipts: [ghost] })));
      },
    });
    await expect(rollback).rejects.toThrow();
    expect((await h.repo().plan(CHANGE))?.version).toBe(1);
    expect(h.bus.published.length).toBe(published);
  });
});

describe("runEffect", () => {
  beforeEach(async () => {
    h = await setupUnits();
  });
  afterEach(async () => {
    await h.dispose();
  });

  test("a pre refusal runs no effect", async () => {
    const cmd = stubStart(h);
    const r = await runEffect(h.deps, idOf("unit", "nope"), cmd);
    expect(r).toMatchObject({ ok: false, error: { code: "unit-not-found" } });
    expect(cmd.effectCalls).toBe(0);
  });

  test("three lost versions re-decide the record without re-running effects; a fourth throws", async () => {
    expect(MAX_RECORD_REDECIDES).toBe(3);
    const unitId = await planAndLock();
    let losses = 3;
    const realPlan = h.deps.repos;
    const racing = (db: Kysely<UnitsDb>) => {
      const repo = realPlan(db);
      if (db !== h.store.db) return repo;
      return {
        ...repo,
        plan: async (changeId: typeof CHANGE) => {
          const plan = await repo.plan(changeId);
          if (armed && losses > 0) {
            losses -= 1;
            await bumpBehind(h.store.db);
          }
          return plan;
        },
      };
    };
    let armed = false;
    const deps = { ...h.deps, repos: racing };
    const cmd = stubStart(h, {
      effects: async () => {
        armed = true;
      },
    });
    must(await runEffect(deps, unitId, cmd));
    expect(losses).toBe(0);
    expect(cmd.effectCalls).toBe(1);
    expect(cmd.recordCalls).toBe(1);

    armed = false;
    losses = 4;
    // A second effect needs a fresh unit state: drop the start so `pre` passes again.
    await h.store.db.deleteFrom("unit_receipt").execute();
    const cmd2 = stubStart(h, {
      effects: async () => {
        armed = true;
      },
    });
    await expect(runEffect(deps, unitId, cmd2)).rejects.toThrow("kept changing");
    expect(cmd2.effectCalls).toBe(1);
  });

  test("facts for the record are read again after a lost version", async () => {
    const unitId = await planAndLock();
    const stub = stubStart(h);
    let reads = 0;
    const seen: number[] = [];
    const cmd: EffectCommand<UnitId, string, number, Receipt> = {
      ...stub,
      recordFacts: async () => {
        reads += 1;
        if (reads === 1) await bumpBehind(h.store.db);
        return reads;
      },
      record: (state, p, e, facts) => {
        seen.push(facts);
        return stub.record(state, p, e, undefined);
      },
    };
    must(await runEffect(h.deps, unitId, cmd));
    expect(reads).toBe(2);
    expect(stub.effectCalls).toBe(1);
    expect(seen).toEqual([2]);
  });

  test("the unit mutex runs two concurrent commands one after the other", async () => {
    const unitId = await planAndLock();
    const gate = Promise.withResolvers<void>();
    const cmd = stubStart(h, { effects: () => gate.promise });
    const first = runEffect(h.deps, unitId, cmd);
    const second = runEffect(h.deps, unitId, cmd);
    await Bun.sleep(10);
    expect(cmd.effectCalls).toBe(1);
    gate.resolve();
    const results = await Promise.all([first, second]);
    expect(results[0].ok).toBe(true);
    expect(results[1]).toMatchObject({ ok: false, error: { code: "unit-running" } });
    expect(cmd.effectCalls).toBe(1);
    expect(await h.repo().receipts(CHANGE)).toHaveLength(1);
  });

  test("Write publishes the version: write, lock, start → 1, 2, 3", async () => {
    const unitId = await planAndLock();
    must(await runEffect(h.deps, unitId, stubStart(h)));
    expect(h.unitsChanged()).toEqual([1, 2, 3]);
    const changed = h.bus.published.filter((e) => e.type === "units.changed");
    expect(changed.map((e) => e.payload)).toEqual(
      [1, 2, 3].map((version) => ({ changeId: CHANGE, version })),
    );
  });

  test("spans carry change.id, unit.id and error.code; logs never carry the Verify command", async () => {
    const unitId = await planAndLock();
    must(await runEffect(h.deps, unitId, stubStart(h)));
    await runEffect(h.deps, unitId, stubStart(h));
    h.setPhase("build");
    await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" });
    const starts = h.tracer.spans.filter((s) => s.name === "units.start");
    expect(starts[0]?.attributes).toEqual({ "unit.id": unitId, "change.id": CHANGE });
    expect(starts[1]?.attributes).toEqual({
      "unit.id": unitId,
      "change.id": CHANGE,
      "error.code": "unit-running",
    });
    const writes = h.tracer.spans.filter((s) => s.name === "units.writePlan");
    expect(writes.at(-1)?.attributes).toEqual({ "change.id": CHANGE, "error.code": "wrong-phase" });
    const logged = JSON.stringify(h.logger.logs);
    expect(h.logger.logs.length).toBeGreaterThan(0);
    expect(logged).not.toContain("form.test.ts");
  });
});
