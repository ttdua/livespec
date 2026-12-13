import {
  domainError,
  err,
  ok,
  type DomainError,
  type ProjectId,
  type RequestId,
  type RequestKind,
  type Result,
  type Span,
} from "@livespec/contracts";
import { formatReference, type Reference } from "@livespec/references";
import { claimSupport, type SupportedClaim } from "../domain/claims.ts";
import { contentVersion } from "../domain/content-version.ts";
import { gateReview } from "../domain/findings.ts";
import type {
  EvidenceResolution,
  Request,
  RequestRound,
  RequestState,
  RequestSubject,
  ReviewFinding,
  ThreadMessage,
} from "../domain/request.ts";
import { readRepo, type RequestsServiceDeps } from "./deps.ts";
import type { ItemRef } from "./ports.ts";

export type RequestView = Request &
  Readonly<{
    contentVersion: string;
    rounds: readonly RequestRound[];
    thread: readonly ThreadMessage[];
    evidence: readonly EvidenceResolution[];
    claims: readonly SupportedClaim[];
    findings?: readonly ReviewFinding[];
  }>;

export type RequestRow = Readonly<{
  id: RequestId;
  kind: RequestKind;
  subject: RequestSubject;
  ask: string;
  whyNow: string;
  blocking: boolean;
  state: RequestState["stage"];
  awaitingRevision: boolean;
  round: number;
  openedAt: Date;
}>;

/** Evidence and claim references, each once, evidence first. */
function distinctReferences(request: Request): readonly Reference[] {
  const all = [...request.content.evidence, ...request.content.briefing.flatMap((c) => c.evidence)];
  const seen = new Set<string>();
  return all.filter((ref) => {
    const key = formatReference(ref);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Resolutions of the distinct references, and those of the evidence in content order. */
export async function resolveEvidence(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<{ all: readonly EvidenceResolution[]; evidence: readonly EvidenceResolution[] }> {
  const all = await deps.evidence.resolveMany(request.projectId, distinctReferences(request));
  const byKey = new Map(all.map((r) => [formatReference(r.reference), r]));
  const evidence = request.content.evidence.map(
    (ref): EvidenceResolution =>
      byKey.get(formatReference(ref)) ?? { reference: ref, status: "missing" },
  );
  return { all, evidence };
}

/** Every finding of a Define or Plan gate's review; `undefined` for other kinds. */
export async function gateFindings(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<readonly ReviewFinding[] | undefined> {
  const review = gateReview(request.kind);
  const { phaseId, iteration } = request.origin;
  if (
    review === undefined ||
    request.subject.kind !== "change" ||
    phaseId === undefined ||
    iteration === undefined
  ) {
    return undefined;
  }
  const report = await deps.findings.ofPhase({
    changeId: request.subject.changeId,
    phaseId,
    iteration,
    review,
  });
  return report.findings;
}

export async function getRequest(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
): Promise<Result<RequestView, DomainError<"request-not-found">>> {
  const repo = readRepo(deps);
  const request = await repo.get(id);
  if (request === undefined) {
    return err(domainError("request-not-found", `request ${id} not found`, { requestId: id }));
  }
  span.setAttribute("project.id", request.projectId);
  const [rounds, thread, resolved, findings] = await Promise.all([
    repo.rounds(id),
    repo.thread(id),
    resolveEvidence(deps, request),
    gateFindings(deps, request),
  ]);
  return ok({
    ...request,
    contentVersion: contentVersion(request.revision, resolved.evidence),
    rounds,
    thread,
    evidence: resolved.evidence,
    claims: claimSupport(request.content.briefing, resolved.all),
    ...(findings === undefined ? {} : { findings }),
  });
}

export const rowOf = (r: Request): RequestRow => ({
  id: r.id,
  kind: r.kind,
  subject: r.subject,
  ask: r.content.ask,
  whyNow: r.content.whyNow,
  blocking: r.content.ifNotAnswered.blocking,
  state: r.state.stage,
  awaitingRevision: r.state.stage === "open" && r.state.awaitingRevision,
  round: r.round,
  openedAt: r.openedAt,
});

export async function listWaiting(
  deps: RequestsServiceDeps,
  projectId: ProjectId,
): Promise<readonly RequestRow[]> {
  return (await readRepo(deps).listWaiting(projectId)).map(rowOf);
}

export async function listByItem(
  deps: RequestsServiceDeps,
  projectId: ProjectId,
  ref: ItemRef,
): Promise<readonly RequestRow[]> {
  return (await readRepo(deps).listByItem(projectId, ref)).map(rowOf);
}
