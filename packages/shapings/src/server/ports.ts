import type {
  Async,
  ChangeId,
  DomainEvent,
  ForgePort,
  Priority,
  ProjectId,
  RepoRef,
  RequestId,
  ShapingId,
} from "@livespec/contracts";
import type { UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ShapingsDb } from "../store/schema.ts";
import type { ReviewContent } from "../domain/review-content.ts";
import type {
  Finding,
  RelatedIssue,
  Shaping,
  ShapingPin,
  ShapingSource,
  ShapingStep,
} from "../domain/shaping.ts";

/** A stored source: the source as read plus its place and time. */
export type StoredSource = ShapingSource & Readonly<{ seq: number; addedAt: Date }>;
export type SourceRow = StoredSource & Readonly<{ shapingId: ShapingId }>;
export type FindingRow = Finding & Readonly<{ shapingId: ShapingId }>;
export type FindingCounts = Readonly<{ confirmed: number; refuted: number; unclear: number }>;

/** Plain API bound to an executor; the service wraps calls in one `transact` unit. */
export type ShapingRepository = {
  get(id: ShapingId): Promise<Shaping | undefined>;
  byKey(projectId: ProjectId, key: string): Promise<Shaping | undefined>;
  /** Oldest first (open time, then id). */
  byProject(projectId: ProjectId): Promise<readonly Shaping[]>;
  /** Active Shapings of every project. */
  countActive(): Promise<number>;
  /** Queued Shapings of every project, by open time then id. */
  queuedOldestFirst(limit: number): Promise<readonly Shaping[]>;
  /** Rejects on a duplicate id or key. */
  insert(shaping: Shaping, sources: readonly StoredSource[], key?: string): Promise<void>;
  /** Writes `shaping` (its own `version` is the new one) if the stored version is `expectedVersion`. */
  save(shaping: Shaping, expectedVersion: number): Promise<boolean>;
  addSources(rows: readonly SourceRow[]): Promise<void>;
  /** Every stored version, by seq. */
  sources(id: ShapingId): Promise<readonly StoredSource[]>;
  /** Latest version of each source, one query for all ids. */
  sourcesOf(ids: readonly ShapingId[]): Promise<ReadonlyMap<ShapingId, readonly ShapingSource[]>>;
  /** Replaces a stored record with the same issue number; keeps the others. */
  putRelated(id: ShapingId, rows: readonly RelatedIssue[]): Promise<void>;
  /** By issue number. */
  related(id: ShapingId): Promise<readonly RelatedIssue[]>;
  relatedCounts(ids: readonly ShapingId[]): Promise<ReadonlyMap<ShapingId, number>>;
  addFindings(rows: readonly FindingRow[]): Promise<void>;
  findings(id: ShapingId): Promise<readonly Finding[]>;
  findingCounts(ids: readonly ShapingId[]): Promise<ReadonlyMap<ShapingId, FindingCounts>>;
  appendSteps(rows: readonly ShapingStep[]): Promise<void>;
  timeline(id: ShapingId): Promise<readonly ShapingStep[]>;
  /** Records issues per change; rows already recorded are kept. */
  addChangeIssues(
    projectId: ProjectId,
    issues: ReadonlyMap<ChangeId, readonly number[]>,
  ): Promise<void>;
  /** Recorded issues per change of the project, numbers ascending; one query. */
  changeIssues(projectId: ProjectId): Promise<ReadonlyMap<ChangeId, readonly number[]>>;
  bumpVersion(projectId: ProjectId): Promise<number>;
  version(projectId: ProjectId): Promise<number>;
};

export type ShapingRepositoryFactory = (db: Kysely<ShapingsDb>) => ShapingRepository;

/** The unit of work the Shapings service runs each command in. */
export type ShapingUnit = UnitOfWork<ShapingsDb, DomainEvent>;

/** Resolves the project's pack pin before a Shaping opens. */
export type PackPins = {
  pin(projectId: ProjectId): Async<ShapingPin, "project-not-found" | "pack-not-installed">;
};

/** The app-wide limit of active Shapings (`limits.shapingSessions`). */
export type ShapingLimit = { max(): Promise<number> };

/** In-unit: the review request of a brief; its writes commit or roll back with `unit`. */
export type ShapingReviews<U> = {
  /** Idempotent per `key`; `version` is the Shaping's reference version. */
  open(
    unit: U,
    req: {
      projectId: ProjectId;
      shapingId: ShapingId;
      version: number;
      round: number;
      content: ReviewContent;
      key: string;
    },
  ): Async<RequestId, "unavailable">;
  /** Does nothing for a request that is closed or not stored. */
  withdraw(unit: U, requestId: RequestId, reason: string): Promise<void>;
};

/** Shapings with a pending question or request. */
export type ShapingSignals = {
  pending(projectId: ProjectId): Promise<ReadonlySet<ShapingId>>;
};

export type ChangeStageOf = { name: string; stage: "not-started" | "started" | "closed" };

export type NewChangeRequest = Readonly<{
  projectId: ProjectId;
  base: string;
  priority: Priority;
  dependsOn: readonly ChangeId[];
  shapingId: ShapingId;
  context: { summary: string; references: readonly string[]; notes: readonly string[] };
  key: string;
}>;

/** In-unit, acting for the approving user; events go to `unit.recordEvent`. */
export type ChangeCreator<U> = {
  stages(
    unit: U,
    projectId: ProjectId,
    ids: readonly ChangeId[],
  ): Promise<ReadonlyMap<ChangeId, ChangeStageOf | "missing">>;
  create(unit: U, req: NewChangeRequest): Async<{ id: ChangeId; name: string }, string>;
  appendNote(unit: U, changeId: ChangeId, note: string): Async<void, string>;
};

/** The forge and repository of a project. */
export type ShapingForge = {
  forProject(projectId: ProjectId): Async<{ forge: ForgePort; repo: RepoRef }, string>;
};
