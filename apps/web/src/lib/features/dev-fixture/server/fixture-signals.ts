import type { StatusReason, StatusSignalSource } from "@livespec/changes";
import type { ChangeId, EventBus, IdGenerator, ProjectId, ShapingId } from "@livespec/contracts";
import type { ShapingSignals } from "@livespec/shapings";

export type SignalReason = { code: StatusReason["code"]; detail?: string };
export type SignalTarget = {
  projectId: ProjectId;
  changeId?: ChangeId;
  shapingId?: ShapingId;
  reasons: readonly SignalReason[];
};

export type ShippingProblem = { projectId: ProjectId; changeId: ChangeId; message: string };

export type FixtureSignals = {
  changes: StatusSignalSource;
  shapings: ShapingSignals;
  /** Sets the reasons of one change, or the pending flag of one Shaping, and wakes the board. */
  set(input: SignalTarget): Promise<void>;
  /** Gives one change a `system-problem` and wakes the board with `shipment.changed` only. */
  setShippingProblem(input: ShippingProblem): Promise<void>;
  clear(): void;
};

/** Dev signal sources the e2e tests set; the bus is resolved when a signal is set. */
export function createFixtureSignals(
  bus: () => Promise<EventBus>,
  ids: Pick<IdGenerator, "next">,
): FixtureSignals {
  const reasons = new Map<ProjectId, Map<ChangeId, readonly StatusReason[]>>();
  const pending = new Map<ProjectId, Set<ShapingId>>();
  const setReasons = (
    projectId: ProjectId,
    changeId: ChangeId,
    next: readonly StatusReason[],
  ): void => {
    const map = reasons.get(projectId) ?? new Map<ChangeId, readonly StatusReason[]>();
    if (next.length === 0) map.delete(changeId);
    else map.set(changeId, next);
    reasons.set(projectId, map);
  };
  return {
    changes: {
      signals: async (projectId) => new Map(reasons.get(projectId) ?? []),
    },
    shapings: {
      pending: async (projectId) => new Set(pending.get(projectId) ?? []),
    },
    clear() {
      reasons.clear();
      pending.clear();
    },
    async setShippingProblem({ projectId, changeId, message }) {
      setReasons(projectId, changeId, [{ code: "system-problem", detail: message }]);
      await (
        await bus()
      ).publish([
        {
          id: ids.next("event"),
          type: "shipment.changed",
          occurredAt: new Date(),
          projectId,
          payload: { changeId, version: 1 },
        },
      ]);
    },
    async set({ projectId, changeId, shapingId, reasons: next }) {
      if (changeId !== undefined) setReasons(projectId, changeId, next);
      if (shapingId !== undefined) {
        const set = pending.get(projectId) ?? new Set<ShapingId>();
        if (next.length === 0) set.delete(shapingId);
        else set.add(shapingId);
        pending.set(projectId, set);
      }
      await (
        await bus()
      ).publish([
        {
          id: ids.next("event"),
          type: "request.opened",
          occurredAt: new Date(),
          projectId,
          payload: {
            requestId: ids.next("request"),
            kind: "question",
            ...(changeId === undefined ? {} : { changeId }),
            ...(shapingId === undefined ? {} : { shapingId }),
          },
        },
      ]);
    },
  };
}
