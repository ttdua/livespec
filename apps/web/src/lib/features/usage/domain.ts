import type { TokenUsage } from "@livespec/contracts";
import type { CostSummary, WorkflowMetrics } from "@livespec/usage";

export { USAGE_WINDOWS, windowRange, type UsageWindow } from "./domain/window.ts";

export type ChangeCost =
  | {
      status: "ok";
      changeId: string;
      cost: CostSummary;
      tokens: TokenUsage;
      records: number;
      cacheHitRate?: number;
    }
  | { status: "invalid" };

export type ChangeCostBreakdown = {
  perPhase: WorkflowMetrics["costPerPhase"];
  perUnit: WorkflowMetrics["units"]["costPerUnit"];
};

export type UsageScopes = {
  projects: { id: string; name: string }[];
  changes: { id: string; name: string }[];
};
