import {
  err,
  ok,
  type Async,
  type ChangeId,
  type ProjectId,
  type UsageRecord,
} from "@livespec/contracts";
import { aggregate, type UsageAggregate, type UsageGrouping } from "../domain/aggregate.ts";
import { costOf, type RecordCost } from "../domain/cost.ts";
import {
  computeWorkflowMetrics,
  type TierShares,
  type WorkflowMetrics,
} from "../domain/metrics/index.ts";
import { resolvePrice, type PriceCatalog, type ResolvedPrice } from "../domain/prices.ts";
import { createFactRepository, PriceRepository, SqliteUsage } from "../store/index.ts";
import type { UsageDeps } from "./deps.ts";
import { validateWindow } from "./query-validation.ts";
import { traced } from "@livespec/contracts/app";

export type CostsQuery = {
  from: Date;
  to: Date;
  projectId?: ProjectId;
  changeId?: ChangeId;
  groupBy: UsageGrouping;
  timeZone?: string;
  stackBy?: UsageGrouping;
};

export type WorkflowQuery = {
  from: Date;
  to: Date;
  projectId?: ProjectId;
  changeId?: ChangeId;
  targetMix?: TierShares;
};

export type UsageReports = {
  costs(q: CostsQuery): Async<UsageAggregate, "invalid-query">;
  workflow(q: WorkflowQuery): Async<WorkflowMetrics, "invalid-query">;
};

/** Reads the price book once; the returned function prices each record by its model id. */
async function recordPricer(
  prices: PriceRepository,
  catalog: PriceCatalog,
): Promise<(r: UsageRecord) => RecordCost> {
  const book = await prices.book();
  const resolved = new Map<string, ResolvedPrice>();
  return (r) => {
    let price = resolved.get(r.modelId);
    if (price === undefined) {
      price = resolvePrice(r.modelId, book, catalog);
      resolved.set(r.modelId, price);
    }
    return costOf(r.tokens, price);
  };
}

const filters = (q: { projectId?: ProjectId; changeId?: ChangeId }) => ({
  ...(q.projectId === undefined ? {} : { projectId: q.projectId }),
  ...(q.changeId === undefined ? {} : { changeId: q.changeId }),
});

export function createUsageReports(deps: UsageDeps): UsageReports {
  const usage = new SqliteUsage(deps.db);
  const facts = createFactRepository(deps.db);
  const prices = new PriceRepository(deps.db);

  async function costs(q: CostsQuery): Async<UsageAggregate, "invalid-query"> {
    const valid = validateWindow(q.from, q.to, q.timeZone);
    if (!valid.ok) return err(valid.error);
    const records = await usage.list({ from: q.from, to: q.to, ...filters(q) });
    const priceOf = await recordPricer(prices, deps.catalog);
    return ok(aggregate(records, priceOf, q.groupBy, q.timeZone ?? "UTC", q.stackBy));
  }

  async function workflow(q: WorkflowQuery): Async<WorkflowMetrics, "invalid-query"> {
    const valid = validateWindow(q.from, q.to);
    if (!valid.ok) return err(valid.error);
    const window = { from: q.from, to: q.to, ...filters(q) };
    const records = await usage.list(window);
    const windowFacts = await facts.list(window);
    const unitIds = [
      ...new Set(records.flatMap((r) => (r.unitId === undefined ? [] : [r.unitId]))),
    ];
    const mergedIds = new Set(
      windowFacts.changes.filter((c) => c.kind === "merged").map((c) => c.changeId),
    );
    const mergedChangeRecords =
      mergedIds.size === 0 ? [] : await usage.list({ changeIds: [...mergedIds] });
    return ok(
      computeWorkflowMetrics({
        records,
        mergedChangeRecords,
        facts: windowFacts,
        unitAttempts: await facts.attemptsOfUnits(unitIds),
        costOf: await recordPricer(prices, deps.catalog),
        ...(q.targetMix === undefined ? {} : { targetMix: q.targetMix }),
        now: deps.clock.now(),
      }),
    );
  }

  return {
    costs: (q) =>
      traced(
        deps.tracer,
        "usage.costs",
        { groupBy: q.groupBy, ...(q.stackBy === undefined ? {} : { stackBy: q.stackBy }) },
        () => costs(q),
      ),
    workflow: (q) => traced(deps.tracer, "usage.workflow", {}, () => workflow(q)),
  };
}
