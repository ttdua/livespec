import type { ChangeId, RequestId, UnitId } from "@livespec/contracts";
import type { BaseReport } from "../../src/domain/base-report.ts";
import type { Amendment, Receipt, Unit, UnitPlan } from "../../src/domain/unit.ts";
import type { UnitRepository } from "../../src/server/ports.ts";

/** One shared in-memory state; the returned factory ignores its executor. */
export function inMemoryUnitRepositories(): () => UnitRepository {
  const plans = new Map<ChangeId, UnitPlan>();
  const units = new Map<UnitId, Unit>();
  const receipts: Receipt[] = [];
  const amendments = new Map<string, Amendment>();
  const reports = new Map<ChangeId, BaseReport>();
  const changeOfUnit = (id: UnitId) => units.get(id)?.changeId;

  const repo: UnitRepository = {
    async plan(changeId) {
      return plans.get(changeId);
    },
    async unitById(id) {
      return units.get(id);
    },
    async units(changeId) {
      return [...units.values()]
        .filter((u) => u.changeId === changeId)
        .toSorted((a, b) => a.position - b.position || (a.name < b.name ? -1 : 1));
    },
    async receipts(changeId) {
      return receipts
        .filter((r) => changeOfUnit(r.unitId) === changeId)
        .toSorted((a, b) => (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : a.seq - b.seq));
    },
    async amendments(changeId) {
      return [...amendments.values()]
        .filter((a) => a.changeId === changeId)
        .toSorted((a, b) => (a.id < b.id ? -1 : 1));
    },
    async amendmentByRequest(requestId: RequestId) {
      return [...amendments.values()].find((a) => a.requestId === requestId);
    },
    async unitByStuck(requestId) {
      return [...units.values()].find((u) => u.stuckRequestId === requestId);
    },
    async awaitedRequests() {
      const byId = <T extends { readonly id: string }>(rows: Iterable<T>) =>
        [...rows].toSorted((a, b) => (a.id < b.id ? -1 : 1));
      const stuck = byId(units.values()).flatMap((u) =>
        u.dropped || u.stuckRequestId === undefined
          ? []
          : [{ changeId: u.changeId, requestId: u.stuckRequestId }],
      );
      const pending = byId(amendments.values()).flatMap((a) =>
        a.state === "pending" ? [{ changeId: a.changeId, requestId: a.requestId }] : [],
      );
      return [...stuck, ...pending];
    },
    async baseReport(changeId) {
      return reports.get(changeId);
    },
    async openBaseReports() {
      return [...reports]
        .filter(([, report]) => report.state !== "done")
        .toSorted(([a], [b]) => (a < b ? -1 : 1))
        .map(([changeId, report]) => ({ changeId, ...report }));
    },
    async saveBaseReport(changeId, report) {
      reports.set(changeId, report);
    },
    async savePlan(plan, expectedVersion) {
      const stored = plans.get(plan.changeId);
      if (expectedVersion === 0 ? stored !== undefined : stored?.version !== expectedVersion) {
        return false;
      }
      plans.set(plan.changeId, plan);
      return true;
    },
    async putUnits(batch) {
      for (const unit of batch) {
        const clash = [...units.values()].find(
          (u) => u.changeId === unit.changeId && u.name === unit.name && u.id !== unit.id,
        );
        if (clash !== undefined) throw new Error(`duplicate unit name ${unit.name}`);
        units.set(unit.id, unit);
      }
    },
    async appendReceipt(receipt) {
      if (!units.has(receipt.unitId)) throw new Error(`unknown unit ${receipt.unitId}`);
      if (receipts.some((r) => r.unitId === receipt.unitId && r.seq === receipt.seq)) {
        throw new Error(`duplicate receipt ${receipt.unitId}/${receipt.seq}`);
      }
      receipts.push(receipt);
    },
    async putAmendment(amendment) {
      amendments.set(amendment.id, amendment);
    },
  };
  return () => repo;
}
