import {
  domainError,
  err,
  isOneOf,
  ok,
  SESSION_ROLES,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import type { Denial } from "./values.ts";

const invalid = (message: string) => err(domainError("invalid-setting", message));
const FORBIDDEN_START = /^[+-]/;

/** A name a denial may hold: non-empty, no comma or wildcard, no leading + or -. */
export const isValidToolName = (name: string): boolean =>
  name !== "" && !/[*,]/.test(name) && !FORBIDDEN_START.test(name);

export function validateDenial(d: unknown): Result<Denial, DomainError<"invalid-setting">> {
  if (typeof d !== "object" || d === null) return invalid("denial must be an object");
  const { role, kind, name } = d as Record<string, unknown>;
  if (role !== null && !isOneOf(SESSION_ROLES, role))
    return invalid(`unknown role: ${String(role)}`);
  if (kind !== "server" && kind !== "tool") return invalid("kind must be server or tool");
  if (typeof name !== "string" || name === "") return invalid("name must not be empty");
  if (!isValidToolName(name)) {
    return invalid("name must not hold a wildcard or comma, or start with + or -");
  }
  return ok({ role, kind, name });
}
