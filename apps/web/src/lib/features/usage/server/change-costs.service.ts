import {
  ok,
  parseId,
  ZERO_USAGE,
  type DomainError,
  type ProjectId,
  type Result,
} from "@livespec/contracts";
import type { UsageReports, UsageRow } from "@livespec/usage";
import type { ChangeCost } from "../domain.ts";
import type { ChangeCostRef } from "../schemas/change-cost.schema.ts";

type CostRow = Pick<UsageRow, "cost" | "tokens" | "records" | "cacheHitRate">;

const INVALID: ChangeCost = { status: "invalid" };

const withoutUsage = (changeId: string): ChangeCost => ({
  status: "ok",
  changeId,
  cost: { status: "priced", nanoUsd: 0 },
  tokens: ZERO_USAGE,
  records: 0,
});

const fromRow = (changeId: string, row: CostRow): ChangeCost => ({
  status: "ok",
  changeId,
  cost: row.cost,
  tokens: row.tokens,
  records: row.records,
  ...(row.cacheHitRate === undefined ? {} : { cacheHitRate: row.cacheHitRate }),
});

/** Parsed refs grouped by project; refs with a malformed id are left out. */
function validProjects(refs: readonly ChangeCostRef[]): Map<string, ProjectId> {
  const projects = new Map<string, ProjectId>();
  for (const ref of refs) {
    const project = parseId("project", ref.projectId);
    if (project.ok && parseId("change", ref.changeId).ok)
      projects.set(ref.projectId, project.value);
  }
  return projects;
}

/**
 * The cost of each ref's change, with one `costs` call per project however many changes ask.
 * Resolves to a lookup (or the error of a failed `costs` call); a ref with a malformed id is `{ status: "invalid" }` and never reaches `costs`.
 */
export async function changeCosts(
  reports: Pick<UsageReports, "costs">,
  refs: readonly ChangeCostRef[],
  now: Date,
): Promise<Result<(ref: ChangeCostRef) => ChangeCost, DomainError<"invalid-query">>> {
  const rowsByProject = new Map<string, Map<string, CostRow>>();
  for (const [raw, projectId] of validProjects(refs)) {
    const result = await reports.costs({
      groupBy: "change",
      projectId,
      from: new Date(0),
      to: new Date(now.getTime() + 1),
    });
    if (!result.ok) return result;
    const rows = new Map<string, CostRow>();
    for (const row of result.value.rows) if (row.key !== null) rows.set(row.key, row);
    rowsByProject.set(raw, rows);
  }
  return ok((ref) => {
    const rows = rowsByProject.get(ref.projectId);
    if (rows === undefined || !parseId("change", ref.changeId).ok) return INVALID;
    const row = rows.get(ref.changeId);
    return row === undefined ? withoutUsage(ref.changeId) : fromRow(ref.changeId, row);
  });
}
