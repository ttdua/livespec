import {
  err,
  ok,
  type DomainError,
  type ProjectId,
  type ProjectMode,
  type Result,
} from "@livespec/contracts";
import { MODE_TARGETS } from "@livespec/decider";
import type { TierShares, UsageReports, WorkflowQuery } from "@livespec/usage";
import { windowRange, type ChangeCostBreakdown } from "../domain.ts";
import type { ChangeCostRef } from "../schemas/change-cost.schema.ts";
import type { WorkflowArg } from "../schemas/usage-query.schema.ts";
import { filterIds } from "./query-filters.ts";

/** What `workflowQuery` reads of the project service: the project's mode. */
export type ProjectModes = {
  get(id: ProjectId): Promise<Result<{ settings: { value: { mode: ProjectMode } } }, unknown>>;
};

async function targetMix(
  projects: ProjectModes,
  projectId: ProjectId,
): Promise<TierShares | undefined> {
  const project = await projects.get(projectId);
  if (!project.ok) return undefined;
  const { basic, broad, deep, frontierCap } = MODE_TARGETS[project.value.settings.value.mode];
  return { basic, broad, deep, frontier: frontierCap };
}

/** The workflow query of a window; a project filter adds the tier target of the project's mode. */
export async function workflowQuery(
  arg: WorkflowArg,
  now: Date,
  projects: ProjectModes,
): Promise<Result<WorkflowQuery, DomainError<"invalid-query">>> {
  const filters = filterIds(arg);
  if (!filters.ok) return filters;
  const mix =
    filters.value.projectId === undefined
      ? undefined
      : await targetMix(projects, filters.value.projectId);
  return ok({
    ...windowRange(arg.window, now),
    ...filters.value,
    ...(mix === undefined ? {} : { targetMix: mix }),
  });
}

/** Per-phase and per-unit cost of one change over all its retained records. */
export async function changeCostBreakdown(
  reports: Pick<UsageReports, "workflow">,
  ref: ChangeCostRef,
  now: Date,
): Promise<Result<ChangeCostBreakdown, DomainError<"invalid-query">>> {
  const filters = filterIds(ref);
  if (!filters.ok) return filters;
  const result = await reports.workflow({
    from: new Date(0),
    to: new Date(now.getTime() + 1),
    ...filters.value,
  });
  if (!result.ok) return err(result.error);
  return ok({ perPhase: result.value.costPerPhase, perUnit: result.value.units.costPerUnit });
}
