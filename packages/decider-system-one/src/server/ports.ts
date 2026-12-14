import type { DomainError, ProjectMode, Result, ChangeId, SessionId } from "@livespec/contracts";
import type { DeciderEntry, DeciderStrategy } from "../domain/entry.ts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { DecisionRecord } from "../domain/records.ts";
import type { TierParameters } from "../domain/tier-params.ts";

/** Persistence of the decider list, effort parameters and recorded decisions. Never holds a key value. */
export interface DeciderStore {
  /** Entries in position order. */
  listEntries(): Promise<readonly DeciderEntry[]>;
  insertEntry(e: DeciderEntry): Promise<Result<void, DomainError<"entry-exists">>>;
  /** Overwrites the entry with the same id. */
  saveEntry(e: DeciderEntry): Promise<void>;
  removeEntry(id: string): Promise<boolean>;
  /** Sets the position of each listed entry to its index in `ids`. */
  reorder(ids: readonly string[]): Promise<void>;
  /** `ordered` when never set. */
  getStrategy(): Promise<DeciderStrategy>;
  setStrategy(s: DeciderStrategy): Promise<void>;
  getParameters(mode: ProjectMode): Promise<EffortParameters | undefined>;
  /** Stores validated parameters; on `invalid-parameters` the stored values stay unchanged. */
  saveParameters(p: EffortParameters): Promise<Result<void, DomainError<"invalid-parameters">>>;
  getTierParameters(mode: ProjectMode): Promise<TierParameters | undefined>;
  /** Stores validated tier cut points; on `invalid-parameters` the stored values stay unchanged. */
  saveTierParameters(p: TierParameters): Promise<Result<void, DomainError<"invalid-parameters">>>;
  /** Writes the missing `EFFORT_SEED` and `TIER_SEED` rows; never overwrites a stored row. */
  seed(): Promise<void>;
  /** Unique on `(sessionId, milestoneId)` when `milestoneId` is set. */
  insertDecision(r: DecisionRecord): Promise<Result<void, DomainError<"decision-exists">>>;
  findDecisionByMilestone(
    sessionId: SessionId,
    milestoneId: string,
  ): Promise<DecisionRecord | undefined>;
  /** Decisions of one change in time order (`occurredAt`, then insertion). */
  listDecisions(changeId: ChangeId): Promise<readonly DecisionRecord[]>;
  /**
   * The latest `limit` session decisions of `mode` plus every effort decision of their sessions,
   * in time order (`occurredAt`, then insertion).
   */
  listTuningDecisions(mode: ProjectMode, limit: number): Promise<readonly DecisionRecord[]>;
}
