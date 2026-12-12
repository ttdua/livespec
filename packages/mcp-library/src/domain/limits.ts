import {
  domainError,
  err,
  isOneOf,
  ok,
  PHASE_KINDS,
  SESSION_ROLES,
  type DomainError,
  type PhaseKind,
  type Result,
  type SessionRole,
} from "@livespec/contracts";
import type { Limits } from "./values.ts";

const invalid = (message: string) => err(domainError("invalid-setting", message));

function limit<const T extends readonly string[]>(
  label: string,
  allowed: T,
  values: readonly string[] | null | undefined,
): Result<readonly T[number][] | null, DomainError<"invalid-setting">> {
  if (values === null || values === undefined) return ok(null);
  if (values.length === 0) return invalid(`${label} limit must not be empty`);
  const known: T[number][] = [];
  for (const v of values) {
    if (!isOneOf(allowed, v)) return invalid(`unknown ${label}: ${v}`);
    known.push(v);
  }
  return ok(known);
}

export function validateLimits(
  input: Partial<Limits>,
): Result<Limits, DomainError<"invalid-setting">> {
  const roles = limit("role", SESSION_ROLES, input.roles);
  if (!roles.ok) return roles;
  const phaseKinds = limit("phase kind", PHASE_KINDS, input.phaseKinds);
  if (!phaseKinds.ok) return phaseKinds;
  return ok({ roles: roles.value, phaseKinds: phaseKinds.value });
}

export function admits(l: Limits, role: SessionRole, phaseKind?: PhaseKind): boolean {
  if (l.roles !== null && !l.roles.includes(role)) return false;
  if (l.phaseKinds === null) return true;
  return phaseKind !== undefined && l.phaseKinds.includes(phaseKind);
}
