import type {
  ChangeId,
  ProjectId,
  SessionId,
  ShapingId,
  UnitId,
  AgentId,
  UsageRecordId,
} from "../../kernel/ids.ts";
import type { TokenUsage } from "../../kernel/records.ts";
import type { Async } from "../../kernel/result.ts";
import type { Effort, ModelTier, PhaseKind, SessionRole } from "../../kernel/values.ts";

export type UsageRecord = {
  readonly id: UsageRecordId;
  readonly at: Date;
  readonly projectId: ProjectId;
  readonly shapingId?: ShapingId;
  readonly changeId?: ChangeId;
  readonly unitId?: UnitId;
  readonly sessionId?: SessionId;
  readonly role: SessionRole | "decider";
  readonly phaseKind?: PhaseKind;
  readonly agentId?: AgentId;
  readonly modelId: string;
  readonly tier?: ModelTier;
  readonly effort?: Effort;
  readonly tokens: TokenUsage;
  readonly durationMs: number;
  readonly deciderEntry?: string;
};

/**
 * `from` is inclusive, `to` is exclusive; all given filters combine with AND.
 * `changeIds` matches records whose change is in the list; `[]` matches nothing.
 */
export type UsageQuery = {
  readonly projectId?: ProjectId;
  readonly changeId?: ChangeId;
  readonly changeIds?: readonly ChangeId[];
  readonly sessionId?: SessionId;
  readonly from?: Date;
  readonly to?: Date;
};

/** Stores usage records. Fake: `InMemoryUsage`. */
export interface UsagePort {
  record(r: UsageRecord): Async<void, "conflict">;
  list(q: UsageQuery): Promise<readonly UsageRecord[]>;
  /** Deletes records with `at < cutoff`; returns how many were deleted. */
  deleteBefore(cutoff: Date): Promise<number>;
}
