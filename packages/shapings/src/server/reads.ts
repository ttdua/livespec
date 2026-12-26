import { ok, type Async, type ChangeId, type ProjectId, type ShapingId } from "@livespec/contracts";
import { referenceVersion } from "../domain/reference-version.ts";
import { deriveShapingStatus } from "../domain/status.ts";
import type {
  Finding,
  RelatedIssue,
  Shaping,
  ShapingSource,
  ShapingStatus,
  ShapingStep,
} from "../domain/shaping.ts";
import type { ShapingsDb } from "../store/schema.ts";
import { readRepo, type ShapingsServiceDeps } from "./deps.ts";
import type { FindingCounts, StoredSource } from "./ports.ts";
import { notFound } from "./run-command.ts";

export type ShapingDetail = Shaping &
  Readonly<{
    sources: readonly ShapingSource[];
    related: readonly RelatedIssue[];
    findings: readonly Finding[];
    status: ShapingStatus;
    /** The version a reference to the Shaping carries; `version` counts every write instead. */
    referenceVersion: number;
  }>;

/** A source as listed: the text of the source is left out, its kind is kept. */
export type ListedSource = ShapingSource extends infer S
  ? S extends unknown
    ? Omit<S, "content">
    : never
  : never;

export type ShapingRow = Omit<Shaping, "brief"> &
  Readonly<{
    status: ShapingStatus;
    sources: readonly ListedSource[];
    relatedCount: number;
    findingCounts: FindingCounts;
  }>;

const listed = (s: ShapingSource): ListedSource => {
  const { content: _content, ...rest } = s;
  return rest;
};

const NO_FINDINGS: FindingCounts = { confirmed: 0, refuted: 0, unclear: 0 };

export async function getShaping<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  id: ShapingId,
): Async<ShapingDetail, "shaping-not-found"> {
  const repo = readRepo(deps);
  const shaping = await repo.get(id);
  if (shaping === undefined) return notFound(id);
  const pending = await deps.signals.pending(shaping.projectId);
  const steps = await repo.timeline(id);
  const [sources, related, findings] = await Promise.all([
    repo.sourcesOf([id]),
    repo.related(id),
    repo.findings(id),
  ]);
  const status = deriveShapingStatus(shaping, {
    findings: findings.length,
    pending: pending.has(id),
  });
  return ok({
    ...shaping,
    sources: sources.get(id) ?? [],
    related,
    findings,
    status,
    referenceVersion: referenceVersion(steps),
  });
}

/** A fixed number of queries and one signals call, whatever the number of Shapings. */
export async function listShapings<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  projectId: ProjectId,
): Promise<readonly ShapingRow[]> {
  const repo = readRepo(deps);
  const shapings = await repo.byProject(projectId);
  const ids = shapings.map((s) => s.id);
  const [sources, related, counts, pending] = await Promise.all([
    repo.sourcesOf(ids),
    repo.relatedCounts(ids),
    repo.findingCounts(ids),
    deps.signals.pending(projectId),
  ]);
  return shapings.map((shaping) => {
    const { brief: _brief, ...fields } = shaping;
    const findingCounts = counts.get(shaping.id) ?? NO_FINDINGS;
    const total = findingCounts.confirmed + findingCounts.refuted + findingCounts.unclear;
    return {
      ...fields,
      status: deriveShapingStatus(shaping, { findings: total, pending: pending.has(shaping.id) }),
      sources: (sources.get(shaping.id) ?? []).map(listed),
      relatedCount: related.get(shaping.id) ?? 0,
      findingCounts,
    };
  });
}

export const sources = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  id: ShapingId,
): Promise<readonly StoredSource[]> => readRepo(deps).sources(id);

export const timeline = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  id: ShapingId,
): Promise<readonly ShapingStep[]> => readRepo(deps).timeline(id);

export const changeIssues = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  projectId: ProjectId,
): Promise<ReadonlyMap<ChangeId, readonly number[]>> => readRepo(deps).changeIssues(projectId);

export const shapingsVersion = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  projectId: ProjectId,
): Promise<number> => readRepo(deps).version(projectId);
