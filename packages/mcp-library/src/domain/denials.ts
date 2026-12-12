import {
  domainError,
  err,
  isOneOf,
  isRecord,
  ok,
  SESSION_ROLES,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import { isValidToolName } from "./tool-name.ts";
import type { Denial } from "./values.ts";

const invalid = (message: string) => err(domainError("invalid-setting", message));

const describeRole = (role: unknown): string => {
  if (typeof role === "string") return role;
  // JSON.stringify is typed as string but returns undefined for undefined/functions/symbols.
  const json: unknown = JSON.stringify(role);
  return typeof json === "string" ? json : typeof role;
};

export function validateDenial(d: unknown): Result<Denial, DomainError<"invalid-setting">> {
  if (!isRecord(d)) return invalid("denial must be an object");
  const { role, kind, name } = d;
  if (role !== null && !isOneOf(SESSION_ROLES, role))
    return invalid(`unknown role: ${describeRole(role)}`);
  if (kind !== "server" && kind !== "tool") return invalid("kind must be server or tool");
  if (typeof name !== "string" || name === "") return invalid("name must not be empty");
  if (!isValidToolName(name)) {
    return invalid("name must not hold a wildcard or comma, or start with + or -");
  }
  return ok({ role, kind, name });
}
