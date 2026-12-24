import type { ChangeId, SessionId, UnitId } from "@livespec/contracts";

export type UnitReport = {
  readonly notes: string;
  readonly discoveries: readonly string[];
  readonly testsRun: readonly string[];
};

/** One session used in one round, unique by unit, budget, round and session. */
export type Attempt = {
  readonly unitId: UnitId;
  readonly changeId: ChangeId;
  readonly budgetFrom: number;
  readonly round: number;
  readonly sessionId: SessionId;
  readonly taskId: string;
  readonly openedAt: Date;
  readonly report?: UnitReport;
};
