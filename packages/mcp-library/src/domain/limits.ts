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

function limit<T extends string>(
  label: string,
  values: readonly string[] | null | undefined,
  guard: (v: unknown) => v is T,
): Result<readonly T[] | null, DomainError<"invalid-setting">> {
  if (values === null || values === undefined) return ok(null);
  if (values.length === 0) return invalid(`${label} limit must not be empty`);
  const bad = values.find((v) => !guard(v));
  if (bad !== undefined) return invalid(`unknown ${label}: ${bad}`);
  return ok(values as readonly T[]);
}

export function validateLimits(
  input: Partial<Limits>,
): Result<Limits, DomainError<"invalid-setting">> {
  const roles = limit<SessionRole>("role", input.roles, (v): v is SessionRole =>
    isOneOf(SESSION_ROLES, v),
  );
  if (!roles.ok) return roles;
  const phaseKinds = limit<PhaseKind>("phase kind", input.phaseKinds, (v): v is PhaseKind =>
    isOneOf(PHASE_KINDS, v),
  );
  if (!phaseKinds.ok) return phaseKinds;
  return ok({ roles: roles.value, phaseKinds: phaseKinds.value });
}

export function admits(l: Limits, role: SessionRole, phaseKind?: PhaseKind): boolean {
  if (l.roles !== null && !l.roles.includes(role)) return false;
  if (l.phaseKinds === null) return true;
  return phaseKind !== undefined && l.phaseKinds.includes(phaseKind);
}
