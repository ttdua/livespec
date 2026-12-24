import type {
  ChangeId,
  FindingId,
  ProjectId,
  ReviewId,
  SessionId,
  UnitId,
} from "@livespec/contracts";
import type { ReviewerPersona } from "@livespec/decider";

export type ReviewSubject =
  { readonly kind: "change" } | { readonly kind: "unit"; readonly unitId: UnitId };

/** One reviewer or verifier the loop opened. */
export type ReviewDispatch = {
  readonly sessionId: SessionId;
  readonly taskId: string;
  readonly changeId: ChangeId;
  readonly projectId: ProjectId;
  readonly phaseId: string;
  readonly iteration: number;
  readonly openedAt: Date;
  readonly blocked?: "no-model" | "no-sandbox";
  readonly work:
    | {
        readonly kind: "reviewer";
        readonly roundId?: ReviewId;
        readonly subject: ReviewSubject;
        readonly persona?: ReviewerPersona;
      }
    | {
        readonly kind: "verifier";
        readonly findingIds: readonly FindingId[];
        /** The head of the change at the dispatch. */
        readonly headSha?: string;
      };
  readonly state:
    | { readonly kind: "opening" }
    | { readonly kind: "running"; readonly reminded: boolean }
    | { readonly kind: "ended"; readonly at: Date }
    | { readonly kind: "cancelled"; readonly reason: string; readonly at: Date };
};

export const reviewTaskId = (reserved: SessionId): string => `review:${reserved}`;

export const verifyTaskId = (reserved: SessionId): string => `verify:${reserved}`;
