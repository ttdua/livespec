import type {
  ChangeId,
  DomainError,
  ProjectMode,
  Result,
  SessionId,
  TuningParameter,
} from "@livespec/contracts";
import type { DeciderEntry, DeciderStrategy } from "../domain/entry.ts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { DecisionRecord } from "../domain/records.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import type {
  TargetMix,
  TuningHistoryEntry,
  TuningPolicy,
  TuningState,
} from "../domain/tuning/types.ts";

/** One atomic tuning write: validated parameters, history entries and states. */
export type TuningWrite = {
  readonly effort?: EffortParameters;
  readonly tier?: TierParameters;
  readonly entries: readonly TuningHistoryEntry[];
  readonly states: readonly TuningState[];
};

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
  /** Writes the missing parameter rows, target mixes and policy; never overwrites a stored row. */
  seed(): Promise<void>;
  /**
   * Stores the record and its triggers all or nothing; `decision-exists` when the id or any
   * `(sessionId, trigger id)` pair is already stored.
   */
  insertDecision(r: DecisionRecord): Promise<Result<void, DomainError<"decision-exists">>>;
  /** The latest decision among those of `sessionId` that hold any of `ids`, and every id decided. */
  findDecisionsByTriggers(
    sessionId: SessionId,
    ids: readonly string[],
  ): Promise<{ readonly latest?: DecisionRecord; readonly decided: ReadonlySet<string> }>;
  /** Decisions of one change in time order (`occurredAt`, then insertion). */
  listDecisions(changeId: ChangeId): Promise<readonly DecisionRecord[]>;
  /**
   * The session's own decision and its latest `limit` effort decisions with their triggers, in
   * time order, and whether older ones were left out; a fixed number of queries.
   */
  sessionRecords(
    sessionId: SessionId,
    limit: number,
  ): Promise<{
    readonly session?: DecisionRecord;
    readonly efforts: readonly DecisionRecord[];
    readonly truncated: boolean;
  }>;
  /**
   * The session decisions of `mode` that cover its latest `limit` launches, plus every effort
   * decision of their sessions, in time order (`occurredAt`, then insertion). A launch is a
   * session with a session decision that chose a model (`answer` is not `null`), placed at the
   * latest such decision; a decision without a `sessionId` is its own launch. Every session
   * decision from the oldest counted launch on is returned, those that chose no model included;
   * with fewer than `limit` launches, all of them. Empty when `limit` is zero or less.
   */
  listTuningDecisions(mode: ProjectMode, limit: number): Promise<readonly DecisionRecord[]>;
  /** Every stored target mix (per mode and kind). */
  getTargets(): Promise<readonly TargetMix[]>;
  /** Stores a validated mix with the instant it was set; on `invalid-targets` nothing changes. */
  saveTargets(t: TargetMix): Promise<Result<void, DomainError<"invalid-targets">>>;
  /** The stored policy, or the seed when none is stored. */
  getPolicy(): Promise<TuningPolicy>;
  /** Stores a validated policy; on `invalid-policy` nothing changes. */
  savePolicy(p: TuningPolicy): Promise<Result<void, DomainError<"invalid-policy">>>;
  /** All tuning states, in one read. */
  getTuningStates(): Promise<readonly TuningState[]>;
  /** History entries newest first, filtered by the optional mode and parameter, in one read. */
  listHistory(q: {
    mode?: ProjectMode;
    parameter?: TuningParameter;
    limit: number;
  }): Promise<readonly TuningHistoryEntry[]>;
  findHistory(id: string): Promise<TuningHistoryEntry | undefined>;
  /**
   * One transaction: validates and saves `w.effort` / `w.tier` when present, appends
   * `w.entries`, upserts `w.states` by (parameter, mode). Nothing is written on `invalid-parameters`.
   */
  commitTuning(w: TuningWrite): Promise<Result<void, DomainError<"invalid-parameters">>>;
}
