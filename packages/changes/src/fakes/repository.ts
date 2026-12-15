import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { Change, StepKind, TimelineStep } from "../domain/change.ts";
import type { ChangeRepository } from "../server/ports.ts";

/** One shared in-memory state; the returned factory ignores its executor. */
export function inMemoryChangeRepositories(): () => ChangeRepository {
  const changes = new Map<ChangeId, Change>();
  const keys = new Map<string, ChangeId>();
  const steps: TimelineStep[] = [];
  const boards = new Map<ProjectId, number>();
  const keyOf = (projectId: ProjectId, key: string) => `${projectId}\u0000${key}`;

  const repo: ChangeRepository = {
    async get(id) {
      return changes.get(id);
    },
    async byProject(projectId) {
      return [...changes.values()]
        .filter((c) => c.projectId === projectId)
        .toSorted(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1),
        );
    },
    async byIds(ids) {
      return ids.flatMap((id) => changes.get(id) ?? []);
    },
    async byKey(projectId, key) {
      const id = keys.get(keyOf(projectId, key));
      return id === undefined ? undefined : changes.get(id);
    },
    async names(projectId) {
      return new Set(
        [...changes.values()].filter((c) => c.projectId === projectId).map((c) => c.name),
      );
    },
    async insert(change, key) {
      if (changes.has(change.id)) throw new Error(`duplicate change id ${change.id}`);
      for (const c of changes.values()) {
        if (c.projectId === change.projectId && c.name === change.name) {
          throw new Error(`duplicate change name ${change.name}`);
        }
      }
      if (key !== undefined && keys.has(keyOf(change.projectId, key))) {
        throw new Error(`duplicate idempotency key ${key}`);
      }
      changes.set(change.id, change);
      if (key !== undefined) keys.set(keyOf(change.projectId, key), change.id);
    },
    async save(change, expectedVersion) {
      const stored = changes.get(change.id);
      if (stored === undefined || stored.version !== expectedVersion) return false;
      changes.set(change.id, change);
      return true;
    },
    async lastStepAt(projectId) {
      const last = new Map<ChangeId, Date>();
      for (const s of steps) {
        if (changes.get(s.changeId)?.projectId !== projectId) continue;
        const seen = last.get(s.changeId);
        if (seen === undefined || s.at > seen) last.set(s.changeId, s.at);
      }
      return last;
    },
    async appendSteps(added) {
      for (const step of added) {
        if (steps.some((s) => s.changeId === step.changeId && s.seq === step.seq)) {
          throw new Error(`duplicate step ${step.changeId}#${step.seq}`);
        }
      }
      steps.push(...added);
    },
    async timeline(changeId) {
      return steps.filter((s) => s.changeId === changeId).toSorted((a, b) => a.seq - b.seq);
    },
    async stepsOfKind(projectId: ProjectId, kind: StepKind) {
      return steps
        .filter((s) => s.kind === kind && changes.get(s.changeId)?.projectId === projectId)
        .toSorted(
          (a, b) =>
            a.at.getTime() - b.at.getTime() ||
            (a.changeId < b.changeId ? -1 : a.changeId > b.changeId ? 1 : a.seq - b.seq),
        );
    },
    async bumpBoard(projectId) {
      const next = (boards.get(projectId) ?? 0) + 1;
      boards.set(projectId, next);
      return next;
    },
    async board(projectId) {
      return boards.get(projectId) ?? 0;
    },
  };
  return () => repo;
}
