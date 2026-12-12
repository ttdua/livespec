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
import { ROUTING_DECISIONS, type Routing, type RoutingRecord } from "./values.ts";

type Invalid = DomainError<"invalid-routing">;

const invalid = (message: string) => err(domainError("invalid-routing", message));

const isObject = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null;

export function validateRouting(raw: unknown): Result<Routing, Invalid> {
  if (!isObject(raw)) return invalid("routing must be an object");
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
