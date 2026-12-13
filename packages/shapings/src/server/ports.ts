import type { ProjectId, ShapingId } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { ShapingsDb } from "../store/schema.ts";
import type {
  Finding,
  RelatedIssue,
  Shaping,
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
  bumpVersion(projectId: ProjectId): Promise<number>;
  version(projectId: ProjectId): Promise<number>;
};

export type ShapingRepositoryFactory = (db: Kysely<ShapingsDb>) => ShapingRepository;
