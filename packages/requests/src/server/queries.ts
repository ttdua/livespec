import type { ChangeId, ProjectId, RequestId } from "@livespec/contracts";
import type { GateState, Request } from "../domain/request.ts";
import { readRepo, type RequestsServiceDeps } from "./deps.ts";
import type { RequestRepository } from "./ports.ts";
import type { OpenBlocking, StuckAnswer } from "./requests-service.ts";

const answered = (r: Request, optionId: string): boolean =>
  r.state.stage === "answered" && r.state.answer.optionId === optionId;

const approvedAmong = (gates: readonly Request[]): Request | undefined =>
  gates.find((g) => answered(g, "approve"));

/** A gate of that change, phase and iteration answered `approve`, read through `repo`. */
export async function approvedGate(
  repo: RequestRepository,
  changeId: ChangeId,
  phaseId: string,
  iteration: number,
): Promise<Request | undefined> {
  return approvedAmong(await repo.gates(changeId, phaseId, iteration));
}

/** Any gate of that change, phase and iteration answered `approve`. */
export async function gateApproved(
  deps: RequestsServiceDeps,
  changeId: ChangeId,
  phaseId: string,
  iteration: number,
): Promise<boolean> {
  return (await approvedGate(readRepo(deps), changeId, phaseId, iteration)) !== undefined;
}

/** The approved gate of that origin, otherwise the open one. */
export async function gateState(
  deps: RequestsServiceDeps,
  changeId: ChangeId,
  phaseId: string,
  iteration: number,
): Promise<GateState> {
  const gates = await readRepo(deps).gates(changeId, phaseId, iteration);
  const approved = approvedAmong(gates);
  if (approved !== undefined) return { state: "approved", requestId: approved.id };
  for (const { id, state } of gates) {
    if (state.stage !== "open") continue;
    return { state: state.awaitingRevision ? "awaiting-revision" : "waiting", requestId: id };
  }
  return { state: "none" };
}

/** Any Plan gate of that origin, in any state (the escalation happened). */
export async function gateRequested(
  deps: RequestsServiceDeps,
  changeId: ChangeId,
  phaseId: string,
  iteration: number,
): Promise<boolean> {
  const gates = await readRepo(deps).gates(changeId, phaseId, iteration);
  return gates.some((g) => g.kind === "plan-gate");
}

/** `allowing` for `continue`, `pending` while open, otherwise `not-allowing`. */
export async function stuckAnswer(
  deps: RequestsServiceDeps,
  changeId: ChangeId,
  id: RequestId,
): Promise<StuckAnswer> {
  const r = await readRepo(deps).get(id);
  if (r === undefined || r.subject.kind !== "change" || r.subject.changeId !== changeId) {
    return "not-allowing";
  }
  if (r.state.stage === "open") return "pending";
  return answered(r, "continue") ? "allowing" : "not-allowing";
}

/** Open blocking requests not awaiting a revision, per change of the project. */
export async function openBlockingByChange(
  deps: RequestsServiceDeps,
  projectId: ProjectId,
): Promise<ReadonlyMap<ChangeId, readonly OpenBlocking[]>> {
  const byChange = new Map<ChangeId, OpenBlocking[]>();
  for (const r of await readRepo(deps).openBlocking(projectId)) {
    if (r.subject.kind !== "change") continue;
    const list = byChange.get(r.subject.changeId) ?? [];
    list.push({ requestId: r.id, ask: r.content.ask });
    byChange.set(r.subject.changeId, list);
  }
  return byChange;
}
