import type { ChangeId, Effort, ProjectId, SessionId } from "@livespec/contracts";
import type { EffortParameters } from "./effort-params.ts";

export type DecisionKind = "session" | "effort" | "build-mode" | "scoring";

export type DecisionRecord = {
  readonly id: string;
  readonly projectId: ProjectId;
  readonly changeId?: ChangeId;
  readonly sessionId?: SessionId;
  readonly milestoneId?: string;
  readonly kind: DecisionKind;
  readonly requestId: string;
  readonly occurredAt: Date;
  /** An entry id or `"rules"`. */
  readonly entry: string;
  readonly failedEntries: readonly string[];
  readonly answer: unknown;
  readonly reason: string;
  readonly effort?: {
    readonly probabilities?: Readonly<Partial<Record<Effort, number>>>;
    readonly score?: number;
    readonly params: EffortParameters;
    readonly level: Effort;
    readonly noop: boolean;
  };
};
