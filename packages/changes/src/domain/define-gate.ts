import { domainError, type DomainError } from "@livespec/contracts";
import { decideAuthoring } from "./authoring.ts";
import type { Change, ChangeDocument, ChangeErrorCode, FlowPhase } from "./change.ts";

const REQUIRED_FIELDS = ["problem", "scope"] as const;

export type DefineGateFacts = Readonly<{
  gateApproved: boolean;
  gate: FlowPhase["gate"];
  hasDelta: boolean;
  document: ChangeDocument | undefined;
  docIssues: readonly Readonly<{ message: string; subject: string }>[];
}>;

/**
 * Why the content of the Define gate cannot be asked for, paused or not. Checked in this order:
 * `no-spec-delta`, `document-incomplete` (`details.missing` names `problem` and `scope` when not
 * written) and `invalid-docs` (`details.issues` holds each `{ path, message }`).
 */
export function defineGateContentRefusal(
  facts: Pick<DefineGateFacts, "hasDelta" | "document" | "docIssues">,
): DomainError<ChangeErrorCode> | undefined {
  if (!facts.hasDelta) return domainError("no-spec-delta", "the change has no spec delta");
  const missing = REQUIRED_FIELDS.filter((field) => facts.document?.[field] === undefined);
  if (missing.length > 0) {
    return domainError("document-incomplete", "the change document is incomplete", { missing });
  }
  if (facts.docIssues.length === 0) return undefined;
  const issues = facts.docIssues.map(({ subject, message }) => ({ path: subject, message }));
  return domainError("invalid-docs", "the docs with the delta applied are invalid", { issues });
}

/**
 * Why the Define gate of the change cannot be requested, if it cannot. Checked in this order:
 * the refusals of `decideAuthoring`, `no-gate` for a `self` gate, then those of
 * `defineGateContentRefusal`.
 */
export function defineGateRefusal(
  change: Change,
  facts: DefineGateFacts,
): DomainError<ChangeErrorCode> | undefined {
  const authoring = decideAuthoring(change, facts.gateApproved);
  if (!authoring.ok) return authoring.error;
  if (facts.gate === "self") return domainError("no-gate", "this phase has no gate");
  return defineGateContentRefusal(facts);
}
