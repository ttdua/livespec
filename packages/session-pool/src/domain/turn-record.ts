import type { TurnState } from "@livespec/contracts";

export const TURN_STATES = [
  "running",
  "completed",
  "interrupted",
  "failed",
] as const satisfies readonly TurnState[];

/** One turn of a session; `seq` starts at 1 and `at` is the instant of the last recorded change. */
export type TurnRecord = {
  readonly seq: number;
  readonly state: TurnState;
  /** Tool calls that completed or failed. */
  readonly toolCalls: number;
  readonly failedToolCalls: number;
  readonly at: Date;
};
