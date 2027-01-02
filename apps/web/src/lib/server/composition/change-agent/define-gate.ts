import { defineGateRefusal, type ChangesService } from "@livespec/changes";
import { err, ok, type ChangeId } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { DurableDocs } from "@livespec/durable-docs";
import type { ChangeCaller, ChangeRequests, GateArg } from "@livespec/mcp";
import type { RequestsService } from "@livespec/requests";
import { readGateContent } from "../define-gate-content.ts";
import { ChangesToken, DurableDocsToken, RequestsToken } from "../tokens.ts";
import { changeDocumentReference, specDeltaReference } from "./draft-references.ts";
import { keptInPhase, openOrRevise } from "./gate-evidence.ts";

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
  const content = await readGateContent({ documents: changes, docs }, projectId, id);
  const state = await requests.gateState(id, phase.phaseId, phase.iteration);
  return ok({
    change: change.value,
    phase,
    draft: content.draft,
    state,
    facts: { ...content, gate, gateApproved: state.state === "approved" },
  });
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
  return openOrRevise(services.requests, {
    kind: "define-gate",
    change,
    phase,
    state,
    asker: by.sessionId,
    gate,
    own: drafts,
  });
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
    return requested.ok ? keptInPhase(services, by.changeId, requested.value) : requested;
  };
}
