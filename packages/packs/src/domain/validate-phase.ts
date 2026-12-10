import {
  isOneOf,
  PHASE_KINDS,
  SESSION_ROLES,
  type PhaseKind,
  type SessionRole,
} from "@livespec/contracts";
import { CHECK_CATALOG, checkAllowedIn, type CheckName } from "./catalog.ts";
import type { IssueCollector } from "./issues.ts";
import {
  GATES,
  SUBAGENT_MODES,
  type PackPhase,
  type PhaseSkills,
  type SubagentPolicy,
} from "./manifest.ts";
import {
  expectObject,
  join,
  nonEmptyString,
  rejectUnknown,
  stringList,
  stringMap,
  type Obj,
} from "./validate-fields.ts";

const PHASE_FIELDS = ["id", "kind", "gate", "checks", "skills", "subagents", "fragments"] as const;

function validateChecks(
  c: IssueCollector,
  path: string,
  kind: PhaseKind | undefined,
  value: unknown,
): readonly CheckName[] {
  if (!Array.isArray(value)) {
    c.at(path, "must be a list");
    return [];
  }
  const out: CheckName[] = [];
  value.forEach((raw, i) => {
    const at = join(path, i);
    if (typeof raw !== "string" || !Object.hasOwn(CHECK_CATALOG, raw)) {
      c.at(at, `unknown check ${String(raw)}`);
      return;
    }
    const name = raw as CheckName;
    if (kind !== undefined && !checkAllowedIn(name, kind)) {
      c.at(
        at,
        `check ${name} is not allowed in ${kind} phases (allowed: ${CHECK_CATALOG[name].join(", ")})`,
      );
      return;
    }
    out.push(name);
  });
  return out;
}

function validatePhaseSkills(c: IssueCollector, path: string, value: unknown): PhaseSkills {
  const obj = expectObject(c, path, value);
  if (!obj) return { required: [], optional: [] };
  rejectUnknown(c, path, obj, ["required", "optional"]);
  return {
    required: stringList(c, join(path, "required"), obj.required),
    optional: stringList(c, join(path, "optional"), obj.optional),
  };
}

function validateSkills(c: IssueCollector, path: string, value: unknown): PackPhase["skills"] {
  const obj = expectObject(c, path, value);
  const out: Partial<Record<SessionRole, PhaseSkills>> = {};
  if (!obj) return out;
  for (const [key, set] of Object.entries(obj)) {
    const at = join(path, key);
    if (!isOneOf(SESSION_ROLES, key)) {
      c.at(at, `unknown session role ${key}`);
      continue;
    }
    out[key] = validatePhaseSkills(c, at, set);
  }
  return out;
}

function validateSubagent(
  c: IssueCollector,
  path: string,
  value: unknown,
): SubagentPolicy | undefined {
  const obj = expectObject(c, path, value);
  if (!obj) return undefined;
  rejectUnknown(c, path, obj, ["role", "mode", "when", "skills", "advisory"]);
  const roleOk = isOneOf(SESSION_ROLES, obj.role);
  if (!roleOk) c.at(join(path, "role"), "must be a session role");
  const modeOk = isOneOf(SUBAGENT_MODES, obj.mode);
  if (!modeOk) c.at(join(path, "mode"), "must be auto or always");
  const when = obj.when === undefined ? undefined : stringList(c, join(path, "when"), obj.when);
  const skills =
    obj.skills === undefined ? undefined : stringList(c, join(path, "skills"), obj.skills);
  if (obj.advisory !== undefined && typeof obj.advisory !== "boolean") {
    c.at(join(path, "advisory"), "must be a boolean");
  }
  if (!isOneOf(SESSION_ROLES, obj.role) || !isOneOf(SUBAGENT_MODES, obj.mode)) return undefined;
  return {
    role: obj.role,
    mode: obj.mode,
    ...(when ? { when } : {}),
    ...(skills ? { skills } : {}),
    ...(typeof obj.advisory === "boolean" ? { advisory: obj.advisory } : {}),
  };
}

function validateSubagents(
  c: IssueCollector,
  path: string,
  value: unknown,
): readonly SubagentPolicy[] {
  if (!Array.isArray(value)) {
    c.at(path, "must be a list");
    return [];
  }
  return value.flatMap((item, i) => validateSubagent(c, join(path, i), item) ?? []);
}

export function validatePhase(
  c: IssueCollector,
  path: string,
  raw: unknown,
  seenIds: Set<string>,
): PackPhase | undefined {
  const obj: Obj | undefined = expectObject(c, path, raw);
  if (!obj) return undefined;
  rejectUnknown(c, path, obj, PHASE_FIELDS);
  const id = nonEmptyString(c, join(path, "id"), obj.id);
  if (id !== undefined) {
    if (seenIds.has(id)) c.at(join(path, "id"), `duplicate phase id ${id}`);
    seenIds.add(id);
  }
  const kind = isOneOf(PHASE_KINDS, obj.kind) ? obj.kind : undefined;
  if (kind === undefined) c.at(join(path, "kind"), `must be one of ${PHASE_KINDS.join(", ")}`);
  const gate = isOneOf(GATES, obj.gate) ? obj.gate : undefined;
  if (gate === undefined) c.at(join(path, "gate"), `must be one of ${GATES.join(", ")}`);
  const checks = validateChecks(c, join(path, "checks"), kind, obj.checks);
  const skills = validateSkills(c, join(path, "skills"), obj.skills);
  const subagents = validateSubagents(c, join(path, "subagents"), obj.subagents);
  const fragments = stringMap(c, join(path, "fragments"), obj.fragments);
  if (id === undefined || kind === undefined || gate === undefined) return undefined;
  return { id, kind, gate, checks, skills, subagents, fragments };
}
