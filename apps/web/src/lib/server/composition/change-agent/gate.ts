import { defineGateRefusal, type Change, type ChangesService } from "@livespec/changes";
import { err, ok, type ChangeId } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { DurableDocs } from "@livespec/durable-docs";
import type { ChangeCaller, ChangeRequests, GateArg } from "@livespec/mcp";
import type { Reference } from "@livespec/references";
import type { RequestsService } from "@livespec/requests";
import { ChangesToken, DurableDocsToken, RequestsToken } from "../tokens.ts";
import { changeDocumentReference, specDeltaReference } from "./draft-references.ts";

/** What requesting the Define gate reads and writes. */
export type GateServices = {
  readonly changes: Pick<ChangesService, "get" | "phaseGate" | "document">;
  readonly docs: Pick<DurableDocs, "draft" | "validate">;
  readonly requests: Pick<RequestsService, "gateState" | "open" | "revise">;
};

async function gatherFacts({ changes, docs, requests }: GateServices, id: ChangeId) {
  const change = await changes.get(id);
  if (!change.ok) return change;
  const phaseGate = await changes.phaseGate(id);
  if (!phaseGate.ok) return phaseGate;
  const { gate, phase } = phaseGate.value;
  const { projectId } = change.value;
  const document = await changes.document(id);
  const draft = await docs.draft(projectId, id);
  const docIssues = await docs.validate(projectId, id);
  const state = await requests.gateState(id, phase.phaseId, phase.iteration);
  return ok({
    change: change.value,
    phase,
    draft,
    state,
    facts: {
      gate,
      document,
      gateApproved: state.state === "approved",
      hasDelta: draft !== undefined,
      docIssues: docIssues.map(({ message, itemId }) => ({ message, subject: itemId })),
    },
  });
}

/** The change and its drafts, then the agent's references, each item once. */
function evidenceOf(
  change: Change,
  drafts: readonly Reference[],
  cited: readonly Reference[],
): readonly Reference[] {
  const own: Reference = { kind: "change", id: change.id, version: change.version };
  const byItem = new Map<string, Reference>();
  for (const ref of [own, ...drafts, ...cited]) {
    const item = `${ref.kind}/${ref.id}`;
    if (!byItem.has(item)) byItem.set(item, ref);
  }
  return [...byItem.values()];
}

/**
 * Opens the Define gate of the change's current phase iteration, or revises the open one as the
 * calling session, when `defineGateRefusal` allows it. The change, its document and its spec
 * delta are cited before the caller's evidence.
 */
export async function requestDefineGate(services: GateServices, by: ChangeCaller, gate: GateArg) {
  const gathered = await gatherFacts(services, by.changeId);
  if (!gathered.ok) return gathered;
  const { change, phase, draft, state, facts } = gathered.value;
  const refusal = defineGateRefusal(change, facts);
  if (refusal !== undefined) return err(refusal);
  const drafts = [
    ...(facts.document === undefined
      ? []
      : [changeDocumentReference(change.id, facts.document.version)]),
    ...(draft === undefined ? [] : [specDeltaReference(change.id, draft.revision)]),
  ];
  const content = {
    ask: gate.ask,
    whyNow: gate.whyNow,
    evidence: evidenceOf(change, drafts, gate.evidence),
    briefing: gate.claims,
    ifNotAnswered: { blocking: true, onLater: gate.ifLater },
  };
  const { requests } = services;
  return state.state === "none"
    ? requests.open({
        projectId: change.projectId,
        kind: "define-gate",
        subject: { kind: "change", changeId: change.id },
        origin: { phaseId: phase.phaseId, phaseKind: phase.kind, iteration: phase.iteration },
        asker: by.sessionId,
        content,
      })
    : requests.revise(state.requestId, content, { sessionId: by.sessionId });
}

/** `requestDefineGate` over the app's services, resolved at each call. */
export function defineGateOf(r: Resolver): ChangeRequests["gate"] {
  return async (by, gate) => {
    const services = {
      changes: r.resolve(ChangesToken),
      docs: r.resolve(DurableDocsToken),
      requests: r.resolve(RequestsToken),
    };
    const requested = await requestDefineGate(services, by, gate);
    if (!requested.ok) return requested;
    const { id, round } = requested.value;
    return ok({ requestId: id, round });
  };
}
