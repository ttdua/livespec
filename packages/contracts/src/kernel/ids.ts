import { domainError, type DomainError } from "./errors.ts";
import { err, ok, type Result } from "./result.ts";

export const ID_KINDS = [
  "project",
  "shaping",
  "change",
  "unit",
  "request",
  "input",
  "session",
  "event",
  "agent",
  "doc",
  "verify-run",
  "usage-record",
  "review",
  "finding",
] as const;

export type IdKind = (typeof ID_KINDS)[number];

declare const idBrand: unique symbol;

export type Id<K extends IdKind> = string & { readonly [idBrand]: K };

export type ProjectId = Id<"project">;
export type ShapingId = Id<"shaping">;
export type ChangeId = Id<"change">;
export type UnitId = Id<"unit">;
export type RequestId = Id<"request">;
export type InputId = Id<"input">;
export type SessionId = Id<"session">;
export type EventId = Id<"event">;
export type AgentId = Id<"agent">;
export type DocId = Id<"doc">;
export type VerifyRunId = Id<"verify-run">;
export type UsageRecordId = Id<"usage-record">;
export type ReviewId = Id<"review">;
export type FindingId = Id<"finding">;

const VALID_ID = /^[^\s\p{Cc}]{1,200}$/u;

export function parseId<K extends IdKind>(
  kind: K,
  raw: string,
): Result<Id<K>, DomainError<"invalid-id">> {
  if (!VALID_ID.test(raw)) {
    return err(domainError("invalid-id", `invalid ${kind} id`));
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- the only place a validated string is branded
  return ok(raw as Id<K>);
}

/** Like `parseId` but throws: an invalid literal is a defect, not a failure. */
export function idOf<K extends IdKind>(kind: K, raw: string): Id<K> {
  const parsed = parseId(kind, raw);
  if (!parsed.ok) {
    throw new Error(`invalid ${kind} id: ${JSON.stringify(raw)}`);
  }
  return parsed.value;
}
