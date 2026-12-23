import {
  domainError,
  err,
  isOneOf,
  ok,
  parseId,
  type DomainError,
  type ProjectId,
  type Result,
} from "@livespec/contracts";
import { asText } from "./as-text.ts";
import { isIssueNumber } from "./issue-links.ts";
import { ROUTING_DECISIONS, type Routing, type RoutingRecord } from "./values.ts";

type Invalid = DomainError<"invalid-routing">;

const invalid = (message: string) => err(domainError("invalid-routing", message));

const isObject = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null;

const MAX_NAMED_ISSUES = 20;

const isIssueList = (v: unknown): v is number[] =>
  Array.isArray(v) &&
  v.length <= MAX_NAMED_ISSUES &&
  v.every(isIssueNumber) &&
  new Set(v).size === v.length;

export function validateRouting(raw: unknown): Result<Routing, Invalid> {
  if (!isObject(raw)) return invalid("routing must be an object");
  const target = validateTarget(raw);
  if (!target.ok || raw.issues === undefined) return target;
  if (!isIssueList(raw.issues)) {
    return invalid(`issues must be at most ${MAX_NAMED_ISSUES} distinct positive integers`);
  }
  return ok({ ...target.value, issues: [...raw.issues] });
}

/** The decision and, for `attach`, the change and Input it names. */
function validateTarget(raw: Record<string, unknown>): Result<Routing, Invalid> {
  if (!isOneOf(ROUTING_DECISIONS, raw.decision)) return invalid("unknown routing decision");
  if (raw.decision !== "attach") return ok({ decision: raw.decision });
  const changeId = parseId("change", asText(raw.changeId));
  if (!changeId.ok) return invalid("attach requires a changeId");
  if (raw.inputId === undefined) return ok({ decision: "attach", changeId: changeId.value });
  const inputId = parseId("input", asText(raw.inputId));
  if (!inputId.ok) return invalid("invalid inputId");
  return ok({ decision: "attach", changeId: changeId.value, inputId: inputId.value });
}

export type ValidRecord = {
  projectId: ProjectId;
  messageId: string;
  routing: Routing;
  reason: string;
  evidence: readonly string[];
};

const nonBlank = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const nonBlankList = (v: unknown): v is string[] => Array.isArray(v) && v.every(nonBlank);

export function validateRecord(raw: unknown): Result<ValidRecord, Invalid> {
  if (!isObject(raw)) return invalid("record must be an object");
  const projectId = parseId("project", asText(raw.projectId));
  if (!projectId.ok) return invalid("invalid projectId");
  if (!nonBlank(raw.messageId)) return invalid("messageId must not be blank");
  if (!nonBlank(raw.reason)) return invalid("reason must not be blank");
  if (!nonBlankList(raw.evidence) || raw.evidence.length === 0) {
    return invalid("evidence must be a non-empty list of non-blank quotes");
  }
  const routing = validateRouting(raw.routing);
  if (!routing.ok) return routing;
  return ok({
    projectId: projectId.value,
    messageId: raw.messageId,
    routing: routing.value,
    reason: raw.reason,
    evidence: raw.evidence,
  });
}

export function currentRouting(r: Pick<RoutingRecord, "routing" | "redirects">): Routing {
  const last = r.redirects.at(-1);
  if (last === undefined) return r.routing;
  const { at: _at, ...routing } = last;
  return routing;
}
