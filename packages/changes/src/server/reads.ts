import { ok, type Async, type ChangeId, type ProjectId } from "@livespec/contracts";
import type { Change, ScopeState, StatusReason, TimelineStep } from "../domain/change.ts";
import { allocateName } from "../domain/names.ts";
import { scopeState } from "../domain/scope.ts";
import { slotOrder as orderSlots } from "../domain/slot-order.ts";
import { deriveStatus, type StatusContext } from "../domain/status.ts";
import type { ChangeRow } from "./changes-service.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import type { ChangeRepository, ClosedChange, StepReadOptions } from "./ports.ts";
import { notFound } from "./run-command.ts";

type DependencyState = "open" | "merged" | "abandoned";

const dependencyState = (change: Change): DependencyState =>
  change.state.stage === "closed"
    ? change.state.outcome.kind === "merged"
      ? "merged"
      : "abandoned"
    : "open";

export async function getChange(
  deps: ChangesServiceDeps,
  id: ChangeId,
): Async<Change, "change-not-found"> {
  const change = await readRepo(deps).get(id);
  return change === undefined ? notFound(id) : ok(change);
}

async function dependencyStates(repo: ChangeRepository, changes: readonly Change[]) {
  const ids = [...new Set(changes.flatMap((c) => c.dependsOn))];
  const stored = await repo.byIds(ids);
  return new Map(stored.map((c) => [c.id, dependencyState(c)]));
}

/** Keys of the phase iterations that recorded a `dependency-wait` row. */
async function waits(
  repo: ChangeRepository,
  projectId: ProjectId,
  opts?: StepReadOptions,
): Promise<ReadonlySet<string>> {
  const steps = await repo.stepsOfKind(projectId, "dependency-wait", opts);
  return new Set(steps.map((s) => `${s.changeId}|${s.phaseId}|${s.iteration}`));
}

const isWaiting = (change: Change, waiting: ReadonlySet<string>) =>
  change.state.stage === "started" &&
  waiting.has(`${change.id}|${change.state.phase.phaseId}|${change.state.phase.iteration}`);

async function signalsOf(deps: ChangesServiceDeps, projectId: ProjectId) {
  const maps = await Promise.all(deps.signals.map((source) => source.signals(projectId)));
  const merged = new Map<ChangeId, StatusReason[]>();
  for (const map of maps) {
    for (const [id, reasons] of map) merged.set(id, [...(merged.get(id) ?? []), ...reasons]);
  }
  return merged;
}

const toRow = (change: Change, ctx: StatusContext, updatedAt: Date): ChangeRow => {
  const { context: _context, ...fields } = change;
  return { ...fields, status: deriveStatus(change, ctx), updatedAt };
};

/** The rows of `changes`, status and last-step time included; a fixed number of queries. */
async function rowsOf(
  deps: ChangesServiceDeps,
  projectId: ProjectId,
  changes: readonly Change[],
  opts?: StepReadOptions,
): Promise<readonly ChangeRow[]> {
  const repo = readRepo(deps);
  const dependencies = await dependencyStates(repo, changes);
  const waiting = await waits(repo, projectId, opts);
  const signals = await signalsOf(deps, projectId);
  const rules = await deps.projects.rules(projectId);
  const dependencyBlock = rules?.dependencyBlock ?? "start";
  const lastStep = await repo.lastStepAt(projectId, opts);
  return changes.map((change) =>
    toRow(
      change,
      {
        dependencies,
        dependencyBlock,
        waitingForDeps: isWaiting(change, waiting),
        signals: signals.get(change.id) ?? [],
      },
      lastStep.get(change.id) ?? change.createdAt,
    ),
  );
}

/** Fixed number of repository queries and one call per signal source, whatever the count. */
export async function listChanges(
  deps: ChangesServiceDeps,
  projectId: ProjectId,
): Promise<readonly ChangeRow[]> {
  return rowsOf(deps, projectId, await readRepo(deps).byProject(projectId));
}

/** As `listChanges` for the changes not closed; closed ones add no query and no row. */
export async function listOpenChanges(
  deps: ChangesServiceDeps,
  projectId: ProjectId,
): Promise<readonly ChangeRow[]> {
  const open = await readRepo(deps).openByProject(projectId);
  return rowsOf(deps, projectId, open, { openOnly: true });
}

/** The project's changes closed at or after `since`; a fixed number of queries, no dependency reads. */
export const listClosedSince = (
  deps: ChangesServiceDeps,
  projectId: ProjectId,
  since: Date,
): Promise<readonly ClosedChange[]> => readRepo(deps).closedSince(projectId, since);

/** The listed row of one change. */
export async function changeRow(
  deps: ChangesServiceDeps,
  id: ChangeId,
): Async<ChangeRow, "change-not-found"> {
  const change = await readRepo(deps).get(id);
  if (change === undefined) return notFound(id);
  const [row] = await rowsOf(deps, change.projectId, [change]);
  return row === undefined ? notFound(id) : ok(row);
}

export const timeline = (
  deps: ChangesServiceDeps,
  id: ChangeId,
): Promise<readonly TimelineStep[]> => readRepo(deps).timeline(id);

/** The names creating changes with `bases` in order would get now; an earlier base counts as taken. */
export async function previewNames(
  deps: ChangesServiceDeps,
  projectId: ProjectId,
  bases: readonly string[],
): Promise<readonly string[]> {
  const taken = new Set(await readRepo(deps).names(projectId));
  return bases.map((base) => {
    const name = allocateName(base, taken);
    taken.add(name);
    return name;
  });
}

export const boardVersion = (deps: ChangesServiceDeps, projectId: ProjectId): Promise<number> =>
  readRepo(deps).board(projectId);

export async function slotOrder(
  deps: ChangesServiceDeps,
  projectId: ProjectId,
): Promise<readonly ChangeId[]> {
  return orderSlots(await readRepo(deps).byProject(projectId));
}

export async function scopeOf(
  deps: ChangesServiceDeps,
  id: ChangeId,
): Async<ScopeState, "change-not-found"> {
  const change = await readRepo(deps).get(id);
  if (change === undefined) return notFound(id);
  const flow =
    change.state.stage === "started"
      ? await deps.flows.flow(change.state.pin.versionId)
      : undefined;
  return ok(scopeState(change, flow));
}
