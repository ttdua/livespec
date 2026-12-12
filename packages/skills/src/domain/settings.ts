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
import type { ProjectSkillSetting, SettingInput } from "./values.ts";

const invalid = (message: string) => err(domainError("invalid-setting", message));

function limit<T extends string>(
  label: string,
  values: readonly string[] | null | undefined,
  guard: (v: unknown) => v is T,
): Result<readonly T[] | null, DomainError<"invalid-setting">> {
  if (values === null || values === undefined) return ok(null);
  if (values.length === 0) return invalid(`${label} limit must not be empty`);
  const known = values.filter(guard);
  const bad = values.find((v) => !guard(v));
  if (bad !== undefined) return invalid(`unknown ${label}: ${bad}`);
  return ok(known);
}

export function validateSetting(
  name: string,
  input: SettingInput,
  known: ReadonlySet<string>,
): Result<ProjectSkillSetting | "default", DomainError<"invalid-setting">> {
  if (!known.has(name)) return invalid(`unknown skill: ${name}`);
  const roles = limit<SessionRole>("role", input.roles, (v): v is SessionRole =>
    isOneOf(SESSION_ROLES, v),
  );
  if (!roles.ok) return roles;
  const phaseKinds = limit<PhaseKind>("phase kind", input.phaseKinds, (v): v is PhaseKind =>
    isOneOf(PHASE_KINDS, v),
  );
  if (!phaseKinds.ok) return phaseKinds;
  if (input.enabled && roles.value === null && phaseKinds.value === null) return ok("default");
  return ok({ name, enabled: input.enabled, roles: roles.value, phaseKinds: phaseKinds.value });
}
