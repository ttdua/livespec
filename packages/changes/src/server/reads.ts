import { ok, type Async, type ChangeId, type ProjectId } from "@livespec/contracts";
import type { Change, ScopeState, StatusReason, TimelineStep } from "../domain/change.ts";
import { scopeState } from "../domain/scope.ts";
import { slotOrder as orderSlots } from "../domain/slot-order.ts";
import { deriveStatus, type StatusContext } from "../domain/status.ts";
import type { ChangeRow } from "./changes-service.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import type { ChangeRepository } from "./ports.ts";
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
async function waits(repo: ChangeRepository, projectId: ProjectId): Promise<ReadonlySet<string>> {
  const steps = await repo.stepsOfKind(projectId, "dependency-wait");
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

/** Fixed number of repository queries and one call per signal source, whatever the count. */
export async function listChanges(
  deps: ChangesServiceDeps,
  projectId: ProjectId,
): Promise<readonly ChangeRow[]> {
  const repo = readRepo(deps);
  const changes = await repo.byProject(projectId);
  const dependencies = await dependencyStates(repo, changes);
  const waiting = await waits(repo, projectId);
  const signals = await signalsOf(deps, projectId);
  const rules = await deps.projects.rules(projectId);
  const dependencyBlock = rules?.dependencyBlock ?? "start";
  const lastStep = await repo.lastStepAt(projectId);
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

export const timeline = (
  deps: ChangesServiceDeps,
  id: ChangeId,
): Promise<readonly TimelineStep[]> => readRepo(deps).timeline(id);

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
