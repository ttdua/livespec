import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Amendment } from "../../src/domain/unit.ts";
import type { UnitRepository } from "../../src/server/ports.ts";
import { CHANGE, contractOf, planOf, receiptOf, unitOf } from "./builders.ts";

type Setup = () => Promise<{ repo: UnitRepository; dispose: () => Promise<void> }>;

const REQ = idOf("request", "r1");

export const amendmentOf = (id: string, patch: Partial<Amendment> = {}): Amendment => ({
  id,
  changeId: CHANGE,
  unitName: "a",
  op: "edit",
  contract: contractOf(),
  difficulty: "medium",
  reason: "scope grew",
  requestId: idOf("request", `req-${id}`),
  state: "pending",
  ...patch,
});

export function describeUnitRepositoryContract(label: string, setup: Setup): void {
  describe(`unit repository contract: ${label}`, () => {
    let repo: UnitRepository;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ repo, dispose } = await setup());
    });
    afterEach(async () => {
      await dispose();
    });

    test("unitById finds a stored unit and not an unknown id", async () => {
      const unit = unitOf("a", { lockedDigest: "d0", stuckRequestId: REQ });
      await repo.putUnits([unit]);
      expect(await repo.unitById(unit.id)).toEqual(unit);
      expect(await repo.unitById(idOf("unit", "nope"))).toBeUndefined();
    });

    test("plan inserts at expected version 0 and saves only on the stored version", async () => {
      expect(await repo.plan(CHANGE)).toBeUndefined();
      expect(await repo.savePlan(planOf(), 0)).toBe(true);
      expect(await repo.savePlan(planOf(), 0)).toBe(false);
      const locked = planOf({
        version: 2,
        lock: { at: new Date(5), phaseId: "plan", iteration: 1 },
      });
      expect(await repo.savePlan(locked, 1)).toBe(true);
      expect(await repo.plan(CHANGE)).toEqual(locked);
      expect(await repo.savePlan(planOf({ version: 3 }), 1)).toBe(false);
      expect((await repo.plan(CHANGE))?.version).toBe(2);
    });

    test("a base report round-trips, and only those not done are open", async () => {
      const other = idOf("change", "chg-2");
      expect(await repo.baseReport(CHANGE)).toBeUndefined();
      await repo.saveBaseReport(CHANGE, { seq: 1, state: "starting" });
      await repo.saveBaseReport(other, { seq: 4, state: "waiting" });
      await repo.saveBaseReport(CHANGE, { seq: 2, state: "done" });
      expect(await repo.baseReport(CHANGE)).toEqual({ seq: 2, state: "done" });
      expect(await repo.openBaseReports()).toEqual([{ changeId: other, seq: 4, state: "waiting" }]);
    });

    test("the versions of a unit and of its plan round-trip", async () => {
      const unit = unitOf("a", { version: 4 });
      const plan = planOf({ version: 3, revision: 2, revisedAt: new Date(7) });
      await repo.putUnits([unit]);
      await repo.savePlan(plan, 0);
      expect(await repo.unitById(unit.id)).toEqual(unit);
      expect(await repo.plan(CHANGE)).toEqual(plan);
    });

    test("plan without a base sha or lock round-trips", async () => {
      const { baseSha: _base, ...bare } = planOf();
      await repo.savePlan(bare, 0);
      expect(await repo.plan(CHANGE)).toEqual(bare);
    });

    test("units are read in position order and put replaces by id", async () => {
      const b = unitOf("b", { position: 0 });
      const a = unitOf("a", { position: 1 });
      await repo.putUnits([a, b]);
      expect((await repo.units(CHANGE)).map((u) => u.name)).toEqual(["b", "a"]);
      await repo.putUnits([{ ...a, dropped: true, budgetFrom: 2 }]);
      const again = await repo.units(CHANGE);
      expect(again).toHaveLength(2);
      expect(again.find((u) => u.name === "a")).toMatchObject({ dropped: true, budgetFrom: 2 });
      expect(await repo.units(idOf("change", "other"))).toEqual([]);
    });

    test("a unit name is unique within a change", async () => {
      await repo.putUnits([unitOf("a")]);
      await expect(repo.putUnits([unitOf("a", { id: idOf("unit", "u-other") })])).rejects.toThrow();
    });

    test("appending a receipt of an unknown unit rejects", async () => {
      await expect(repo.appendReceipt(receiptOf(unitOf("ghost")))).rejects.toThrow();
    });

    test("receipts append and read by change in unit and seq order", async () => {
      const a = unitOf("a");
      const b = unitOf("b");
      await repo.putUnits([a, b]);
      const full = receiptOf(a, {
        seq: 2,
        kind: "finish",
        round: 1,
        commits: ["c1"],
        merge: { sha: "m1", skipped: true },
        changeRun: {
          runId: idOf("verify-run", "run-2"),
          outcome: "red",
          exitCode: 1,
          outputTail: "x",
        },
        sessionId: idOf("session", "s1"),
        actor: "application",
        at: new Date(9),
      });
      await repo.appendReceipt(full);
      await repo.appendReceipt(receiptOf(b));
      await repo.appendReceipt(receiptOf(a, { seq: 1 }));
      const got = await repo.receipts(CHANGE);
      expect(got.map((r) => `${r.unitId}/${r.seq}`)).toEqual(
        [`${a.id}/1`, `${a.id}/2`, `${b.id}/1`].toSorted(),
      );
      expect(got.find((r) => r.seq === 2)).toEqual(full);
      await expect(repo.appendReceipt(full)).rejects.toThrow();
    });

    test("amendments are read by change and by request id", async () => {
      const one = amendmentOf("a1", { op: "drop" });
      const two = amendmentOf("a2", { state: "applied" });
      await repo.putAmendment(one);
      await repo.putAmendment(two);
      expect(await repo.amendments(CHANGE)).toEqual([one, two]);
      expect(await repo.amendmentByRequest(two.requestId)).toEqual(two);
      expect(await repo.amendmentByRequest(idOf("request", "nope"))).toBeUndefined();
      const rejected = { ...one, state: "rejected" as const };
      await repo.putAmendment(rejected);
      expect((await repo.amendments(CHANGE))[0]).toEqual(rejected);
    });

    test("awaitedRequests lists Stuck requests of kept units, then pending amendments", async () => {
      await repo.putUnits([
        unitOf("b", { stuckRequestId: idOf("request", "stuck-b") }),
        unitOf("a", { stuckRequestId: idOf("request", "stuck-a"), dropped: true }),
        unitOf("c"),
      ]);
      await repo.putAmendment(amendmentOf("a2", { state: "applied" }));
      await repo.putAmendment(amendmentOf("a1"));
      expect(await repo.awaitedRequests()).toEqual([
        { changeId: CHANGE, requestId: idOf("request", "stuck-b") },
        { changeId: CHANGE, requestId: idOf("request", "req-a1") },
      ]);
    });

    test("unitByStuck finds the unit holding the request", async () => {
      await repo.putUnits([unitOf("a", { stuckRequestId: REQ }), unitOf("b")]);
      expect((await repo.unitByStuck(REQ))?.name).toBe("a");
      expect(await repo.unitByStuck(idOf("request", "nope"))).toBeUndefined();
    });
  });
}
