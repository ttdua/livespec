import type { ChangeRow } from "@livespec/changes";
import { formatReference } from "@livespec/references";
import type { ShapingDetail } from "@livespec/shapings";
import type { SessionView } from "@livespec/session-pool/server";
import { statusLine } from "#lib/shared/domain/status-line.ts";
import { canStop, changeActions, shapingActions } from "./actions.ts";
import { evidenceText } from "./evidence.ts";
import { changeRelated, sessionRelated, type ChangeRelatedInput } from "./related.ts";
import { shapingRelated, type ShapingRelatedInput } from "./shaping-related.ts";
import type { ChangeBody, SessionBody, ShapingBody, ShapingOutcomeView } from "./types.ts";

type ChangeBodyInput = Omit<ChangeRelatedInput, "changes"> &
  Readonly<{ changes: readonly ChangeRow[] }>;

export function changeBody(input: ChangeBodyInput): ChangeBody {
  const { change } = input.facts;
  const { state } = change;
  const status = input.changes.find((c) => c.id === change.id)?.status;
  const names = new Map(input.changes.map((c) => [c.id, c.name]));
  const main =
    state.stage === "started"
      ? input.sessions.find((s) => s.role === "main" && s.current)
      : undefined;
  return {
    projectId: change.projectId,
    status: status?.status ?? "",
    reasons: statusLine(status?.reasons ?? [], names),
    actions: changeActions(change, main),
    groups: changeRelated(input),
  };
}

function outcomeOf({ state }: ShapingDetail): ShapingOutcomeView | undefined {
  if (state.stage === "declined") return { kind: "declined", reason: state.reason };
  if (state.stage !== "approved") return undefined;
  const { created, amended, noChangeReason } = state.outcome;
  return {
    kind: "approved",
    changes: [...created, ...amended].map(({ id, name }) => ({
      label: name,
      ref: formatReference({ kind: "change", id, version: 1 }),
    })),
    ...(noChangeReason === undefined ? {} : { noChangeReason }),
  };
}

export function shapingBody(input: ShapingRelatedInput): ShapingBody {
  const { detail, sessions } = input;
  const outcome = outcomeOf(detail);
  return {
    projectId: detail.projectId,
    status: detail.status,
    reasons: [],
    actions: shapingActions(detail, sessions),
    groups: shapingRelated(input),
    findings: detail.findings.map(({ seq, claim, status, evidence }) => ({
      seq,
      claim,
      status,
      evidence: evidence.map(evidenceText),
    })),
    ...(outcome === undefined ? {} : { outcome }),
  };
}

/** `subject` is the change or Shaping the session works for. */
export function sessionBody(
  session: SessionView,
  label: string,
  subject: Readonly<{ title: string; state: string }>,
): SessionBody {
  const { model, effort, endedAt } = session;
  const { kind, id } = session.subject;
  return {
    projectId: session.projectId,
    label,
    role: session.role,
    state: session.state,
    ...(model === null ? {} : { agent: model.agentId, model: model.modelId }),
    ...(effort === null ? {} : { effort }),
    startedAt: session.createdAt.toISOString(),
    ...(endedAt === null ? {} : { endedAt: endedAt.toISOString() }),
    held: session.held,
    canStop: canStop(session),
    groups: sessionRelated({ ref: { kind, id }, ...subject }),
  };
}
