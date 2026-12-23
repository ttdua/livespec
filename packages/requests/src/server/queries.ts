import type { ChangeId, ProjectId, RequestId, Span } from "@livespec/contracts";
import type { Request } from "../domain/request.ts";
import type { NewRequest } from "../domain/validate-request.ts";
import { open } from "./commands.ts";
import { readRepo, type RequestsServiceDeps } from "./deps.ts";
import type { IterationStuck, OpenBlocking, StuckAnswer } from "./requests-service.ts";

const answered = (r: Request, optionId: string): boolean =>
  r.state.stage === "answered" && r.state.answer.optionId === optionId;

/** Any gate of that change, phase and iteration answered `approve`. */
export async function gateApproved(
  deps: RequestsServiceDeps,
  changeId: ChangeId,
  phaseId: string,
  iteration: number,
): Promise<boolean> {
  const gates = await readRepo(deps).gates(changeId, phaseId, iteration);
  return gates.some((g) => answered(g, "approve"));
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

/** The application's Stuck request of the change-iterations cap. */
export function stuckRequest(q: IterationStuck): NewRequest {
  return {
    projectId: q.projectId,
    kind: "stuck",
    subject: { kind: "change", changeId: q.changeId },
    origin: q.origin,
    content: {
      ask: `Change iterations cap reached (${q.iterations})`,
      whyNow: q.reason,
      evidence: [{ kind: "change", id: q.changeId, version: q.changeVersion }],
      options: [
        {
          id: "continue",
          label: "Continue",
          consequence: "The change returns and its iteration budget restarts",
          recommended: false,
        },
        {
          id: "stop",
          label: "Stop",
          consequence: "The change stays where it is",
          recommended: false,
        },
      ],
      ifNotAnswered: { blocking: true, onLater: "The change stays stuck" },
    },
    key: `stuck:${q.changeId}:${q.iterations}`,
  };
}

/** Raised once per change and iteration count; a refusal is a defect of the caller's input. */
export async function raiseIterationStuck(
  deps: RequestsServiceDeps,
  span: Span,
  q: IterationStuck,
): Promise<RequestId> {
  const opened = await open(deps, span, stuckRequest(q));
  if (!opened.ok) {
    span.setAttribute("error.code", opened.error.code);
    throw new Error(`stuck request of ${q.changeId} refused: ${opened.error.code}`);
  }
  return opened.value.id;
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
