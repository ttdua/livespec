import type { TurnState } from "@livespec/contracts";

export const TURN_STATES = [
  "running",
  "completed",
  "interrupted",
  "failed",
] as const satisfies readonly TurnState[];

/** Excerpt of what the agent wrote; `cut` is true when the text was shortened. */
export type AgentReport = { readonly text: string; readonly cut: boolean };

/** One turn of a session; `seq` starts at 1 and `at` is the instant of the last recorded change. */
export type TurnRecord = {
  readonly seq: number;
  readonly state: TurnState;
  /** Tool calls that completed or failed. */
  readonly toolCalls: number;
  readonly failedToolCalls: number;
  readonly report?: AgentReport;
  readonly at: Date;
};
