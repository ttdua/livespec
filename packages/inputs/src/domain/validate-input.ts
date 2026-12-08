import {
  domainError,
  err,
  isOneOf,
  ok,
  parseId,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import { asText } from "./as-text.ts";
import { INPUT_CLASSES, type NewInput } from "./values.ts";

const KEY = /^[^\p{Cc}]{1,200}$/u;

const invalid = (message: string) => err(domainError("invalid-input", message));

export function validateNewInput(raw: unknown): Result<NewInput, DomainError<"invalid-input">> {
  if (typeof raw !== "object" || raw === null) return invalid("input must be an object");
  const r = raw as Record<string, unknown>;
  if (!isOneOf(INPUT_CLASSES, r.class)) return invalid("unknown input class");
  if (typeof r.text !== "string" || r.text.trim() === "") return invalid("text must not be blank");
  if (typeof r.idempotencyKey !== "string" || !KEY.test(r.idempotencyKey)) {
    return invalid("idempotencyKey must be 1-200 characters without control characters");
  }
  const projectId = parseId("project", asText(r.projectId));
  if (!projectId.ok) return invalid("invalid projectId");
  const sessionId = parseId("session", asText(r.sessionId));
  if (!sessionId.ok) return invalid("invalid sessionId");
  return ok({
    projectId: projectId.value,
    sessionId: sessionId.value,
    class: r.class,
    text: r.text,
    idempotencyKey: r.idempotencyKey,
  });
}
