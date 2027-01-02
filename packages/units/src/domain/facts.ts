import type { DocId, PhaseKind, ProjectId, VerifyRunId } from "@livespec/contracts";
import type { VerifyResult } from "./unit.ts";

/** What the `ChangeFacts` port reports about a change. */
export type ChangeInfo = {
  readonly projectId: ProjectId;
  readonly name: string;
  readonly stage: "not-started" | "started" | "closed";
  readonly paused: boolean;
  readonly phase?: {
    readonly id: string;
    readonly kind: PhaseKind;
    readonly iteration: number;
    /** The core checks the phase names. */
    readonly checks: readonly string[];
  };
  readonly pastPlan: boolean;
  readonly pinVersionId?: string;
};

/** Whether the plan of a change may still be written. */
export type PlanState = "writable" | "approved" | "left-plan" | "closed" | "paused";

/** What the `ChangeSpec` port reports about the change's spec. */
export type SpecFacts = {
  readonly hasDelta: boolean;
  readonly known: ReadonlyMap<DocId, readonly string[]>;
  readonly delta: readonly {
    readonly requirementId: DocId;
    readonly name: string;
    readonly capabilityId: DocId;
    readonly scenarios: readonly string[];
  }[];
  readonly capabilities: number;
};

/** One Verify run on a base commit, as listed by the runner (oldest first). */
export type BaseRunFact = {
  readonly runId?: VerifyRunId;
  readonly unit: string;
  readonly baseSha?: string;
  readonly command: string;
  readonly state: "running" | "finished";
  readonly result?: VerifyResult;
};
