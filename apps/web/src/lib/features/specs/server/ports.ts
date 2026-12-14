import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { DurableDocs } from "@livespec/durable-docs";

/** The durable docs reads the Specs feature needs (single-item history goes through `histories`). */
export type SpecsDocs = Pick<DurableDocs, "living" | "locks" | "openDeltas" | "histories">;

/** Names of a project's changes, for badges and history. */
export interface ChangeNames {
  names(p: ProjectId): Promise<ReadonlyMap<ChangeId, string>>;
}
