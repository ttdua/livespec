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
import { gateReviewQuery } from "../domain/findings.ts";
import type {
  EvidenceResolution,
  FindingsReport,
  Request,
  RequestOrigin,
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
  origin: RequestOrigin;
  /** Set once answered; `label` is absent for the user's own answer. */
  answer?: Readonly<{
    optionId: string;
    label?: string;
    ownAnswer?: string;
    notes: string;
    at: Date;
  }>;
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

/** The review report of a Define or Plan gate; `undefined` for other kinds. */
export async function gateReport(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<FindingsReport | undefined> {
  const query = gateReviewQuery(request);
  return query === undefined ? undefined : deps.findings.ofPhase(query);
}

/** Every finding of a Define or Plan gate's review; `undefined` for other kinds. */
export async function gateFindings(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<readonly ReviewFinding[] | undefined> {
  return (await gateReport(deps, request))?.findings;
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

/** The user's own answer picks no option of the content, so it has no label. */
function rowAnswer(r: Request): RequestRow["answer"] {
  if (r.state.stage !== "answered") return undefined;
  const { optionId, ownAnswer, notes, at } = r.state.answer;
  const label = r.content.options.find((o) => o.id === optionId)?.label;
  return {
    optionId,
    ...(label === undefined ? {} : { label }),
    ...(ownAnswer === undefined ? {} : { ownAnswer }),
    notes,
    at,
  };
}

export const rowOf = (r: Request): RequestRow => {
  const answer = rowAnswer(r);
  return {
    id: r.id,
    kind: r.kind,
    subject: r.subject,
    origin: r.origin,
    ...(answer === undefined ? {} : { answer }),
    ask: r.content.ask,
    whyNow: r.content.whyNow,
    blocking: r.content.ifNotAnswered.blocking,
    state: r.state.stage,
    awaitingRevision: r.state.stage === "open" && r.state.awaitingRevision,
    round: r.round,
    openedAt: r.openedAt,
  };
};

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
