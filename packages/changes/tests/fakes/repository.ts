import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { Change, ChangeDocument, StepKind, TimelineStep } from "../../src/domain/change.ts";
import type { ChangeRepository, ClosedChange, StepReadOptions } from "../../src/server/ports.ts";

const isOpen = (change: Change) => change.state.stage !== "closed";

/** One shared in-memory state; the returned factory ignores its executor. */
export function inMemoryChangeRepositories(): () => ChangeRepository {
  const changes = new Map<ChangeId, Change>();
  const keys = new Map<string, ChangeId>();
  const steps: TimelineStep[] = [];
  const documents = new Map<ChangeId, ChangeDocument>();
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
    async openByProject(projectId) {
      return (await repo.byProject(projectId)).filter(isOpen);
    },
    async started() {
      return [...changes.values()]
        .filter((c) => c.state.stage === "started")
        .toSorted(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1),
        );
    },
    async closedSince(projectId, since) {
      const closed: ClosedChange[] = [];
      for (const c of changes.values()) {
        if (c.projectId !== projectId || c.state.stage !== "closed") continue;
        if (c.state.closedAt < since) continue;
        closed.push({
          id: c.id,
          name: c.name,
          outcome: c.state.outcome.kind,
          closedAt: c.state.closedAt,
        });
      }
      return closed.toSorted(
        (a, b) =>
          b.closedAt.getTime() - a.closedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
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
    async lastStepAt(projectId, opts) {
      const last = new Map<ChangeId, Date>();
      for (const s of steps) {
        const owner = changes.get(s.changeId);
        if (owner?.projectId !== projectId) continue;
        if (opts?.openOnly === true && !isOpen(owner)) continue;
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
    async stepsOfKind(projectId: ProjectId, kind: StepKind, opts?: StepReadOptions) {
      return steps
        .filter((s) => {
          const owner = changes.get(s.changeId);
          return (
            s.kind === kind &&
            owner?.projectId === projectId &&
            (opts?.openOnly !== true || isOpen(owner))
          );
        })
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
    async document(id) {
      return documents.get(id);
    },
    async saveDocument(document) {
      documents.set(document.changeId, document);
    },
    async board(projectId) {
      return boards.get(projectId) ?? 0;
    },
  };
  return () => repo;
}
