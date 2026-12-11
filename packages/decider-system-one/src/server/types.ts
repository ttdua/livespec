import type {
  BuildModeDecision,
  BuildModeRequest,
  Clock,
  DeciderPort,
  EventBus,
  IdGenerator,
  Logger,
  Tracer,
  ChangeId,
  DomainError,
  Effort,
  EffortDecisionRequest,
  ModelScoring,
  ModelScoringRequest,
  ProjectId,
  ProjectMode,
  Result,
  SessionDecision,
  SessionDecisionRequest,
  SessionId,
} from "@livespec/contracts";
import type { DeciderEntry, DeciderStrategy, EntryDraft, EntryError } from "../domain/entry.ts";
import type { DecisionRecord } from "../domain/records.ts";
import type { DeciderStore } from "./ports.ts";
import type { RedecisionInput } from "../domain/redecision.ts";

/** What the caller knows about the decision; `milestone` and the rest come from `RedecisionInput`. */
export type DecisionContext = RedecisionInput & {
  readonly projectId: ProjectId;
  readonly changeId?: ChangeId;
  readonly sessionId?: SessionId;
  readonly mode: ProjectMode;
  readonly riskSignals: readonly string[];
  readonly supportedEfforts: readonly Effort[];
};

export type DecisionError = DomainError<"unavailable" | "store-failed">;

export type DecisionOutcome<T> = {
  readonly value: T;
  /** `kept` is an effort failure that keeps the current level. */
  readonly source: "decider" | "rules" | "kept";
  /** An entry id or `"rules"`. */
  readonly entry: string;
  readonly failedEntries: readonly string[];
  /** Empty when a policy `keep` made no decision to record. */
  readonly recordId: string;
};

export type EffortChoice = {
  readonly level: Effort;
  readonly noop: boolean;
  readonly reason: string;
  readonly score?: number;
  readonly probabilities?: Readonly<Partial<Record<Effort, number>>>;
};

export type DecisionResult<T> = Promise<Result<DecisionOutcome<T>, DecisionError>>;

export type EntryPatch = Partial<Omit<EntryDraft, "id">>;

export type DeciderListing = {
  readonly entries: readonly DeciderEntry[];
  readonly strategy: DeciderStrategy;
};

export interface DeciderList {
  decideSession(
    req: SessionDecisionRequest,
    ctx: DecisionContext,
    rules: () => SessionDecision,
  ): DecisionResult<SessionDecision>;
  decideEffort(req: EffortDecisionRequest, ctx: DecisionContext): DecisionResult<EffortChoice>;
  decideBuildMode(
    req: BuildModeRequest,
    ctx: DecisionContext,
    rules: () => BuildModeDecision,
  ): DecisionResult<BuildModeDecision>;
  scoreModel(req: ModelScoringRequest, ctx: DecisionContext): DecisionResult<ModelScoring>;
  listDeciders(): Promise<DeciderListing>;
  listDecisions(changeId: ChangeId): Promise<readonly DecisionRecord[]>;
  addEntry(draft: EntryDraft): Promise<Result<DeciderEntry, EntryError>>;
  editEntry(id: string, patch: EntryPatch): Promise<Result<DeciderEntry, EntryError>>;
  removeEntry(id: string): Promise<Result<void, EntryError>>;
  setEnabled(id: string, enabled: boolean): Promise<Result<DeciderEntry, EntryError>>;
  reorderEntries(ids: readonly string[]): Promise<Result<void, EntryError>>;
  setStrategy(strategy: DeciderStrategy): Promise<void>;
}

export type DeciderListDeps = {
  readonly store: DeciderStore;
  readonly ports: (entry: DeciderEntry) => DeciderPort;
  /** Returns an index in `0..n-1`. */
  readonly random: (n: number) => number;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};
