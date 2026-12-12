import {
  domainError,
  err,
  isOneOf,
  ok,
  PHASE_KINDS,
  SESSION_ROLES,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import type { ProjectSkillSetting, SettingInput } from "./values.ts";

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

export function validateSetting(
  name: string,
  input: SettingInput,
  known: ReadonlySet<string>,
): Result<ProjectSkillSetting | "default", DomainError<"invalid-setting">> {
  if (!known.has(name)) return invalid(`unknown skill: ${name}`);
  const roles = limit("role", SESSION_ROLES, input.roles);
  if (!roles.ok) return roles;
  const phaseKinds = limit("phase kind", PHASE_KINDS, input.phaseKinds);
  if (!phaseKinds.ok) return phaseKinds;
  if (input.enabled && roles.value === null && phaseKinds.value === null) return ok("default");
  return ok({ name, enabled: input.enabled, roles: roles.value, phaseKinds: phaseKinds.value });
}
