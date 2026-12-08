import { isOneOf, parseId, type AgentId, type Result } from "@livespec/contracts";
import { isPositiveInteger, isStringArray, nonEmpty } from "./fields.ts";
import { IssueCollector, invalidAgent, type InvalidAgent } from "./issues.ts";
import {
  PI_AI_AGENT_ID,
  SKILL_DELIVERIES,
  type AgentPatch,
  type NewAgentInput,
  type SkillDelivery,
  type WorkerAgent,
} from "./values.ts";

type AgentFields = {
  command: unknown;
  args: unknown;
  skillDelivery: unknown;
  sessionLimit: unknown;
  enabled: unknown;
};

function checkId(c: IssueCollector, raw: unknown): AgentId | undefined {
  if (raw === PI_AI_AGENT_ID) {
    c.at("id", "is reserved for the orchestrator");
    return undefined;
  }
  const parsed = typeof raw === "string" ? parseId("agent", raw) : undefined;
  if (parsed !== undefined && parsed.ok) return parsed.value;
  c.at("id", "must be a valid agent id");
  return undefined;
}

type CheckedFields = Pick<
  WorkerAgent,
  "command" | "args" | "skillDelivery" | "sessionLimit" | "enabled"
>;

/**
 * Validates the editable fields and returns them narrowed. The narrowing is only
 * meaningful when `c` has no issues; callers must call `c.finish` before using the value.
 */
function checkFields(c: IssueCollector, f: AgentFields): CheckedFields {
  if (!nonEmpty(f.command)) c.at("command", "must be a non-empty string");
  if (!isStringArray(f.args)) c.at("args", "must be an array of strings");
  if (!isOneOf(SKILL_DELIVERIES, f.skillDelivery)) {
    c.at("skillDelivery", `must be one of ${SKILL_DELIVERIES.join(", ")}`);
  }
  if (!isPositiveInteger(f.sessionLimit)) {
    c.at("sessionLimit", "must be an integer of at least 1");
  }
  if (typeof f.enabled !== "boolean") c.at("enabled", "must be a boolean");
  return {
    command: f.command as string,
    args: f.args as readonly string[],
    skillDelivery: f.skillDelivery as SkillDelivery,
    sessionLimit: f.sessionLimit as number,
    enabled: f.enabled as boolean,
  };
}

export function validateNewAgent(raw: NewAgentInput): Result<WorkerAgent, InvalidAgent> {
  const c = new IssueCollector();
  const id = checkId(c, raw.id);
  const fields = checkFields(c, {
    command: raw.command,
    args: raw.args ?? [],
    skillDelivery: raw.skillDelivery,
    sessionLimit: raw.sessionLimit,
    enabled: raw.enabled ?? true,
  });
  return c.finish(() => ({ ...fields, args: [...fields.args], id: id as AgentId }), invalidAgent);
}

export function validateAgentPatch(
  agent: WorkerAgent,
  patch: AgentPatch,
): Result<WorkerAgent, InvalidAgent> {
  const c = new IssueCollector();
  const fields = checkFields(c, {
    command: patch.command ?? agent.command,
    args: patch.args ?? agent.args,
    skillDelivery: patch.skillDelivery ?? agent.skillDelivery,
    sessionLimit: patch.sessionLimit ?? agent.sessionLimit,
    enabled: patch.enabled ?? agent.enabled,
  });
  return c.finish(() => ({ ...agent, ...fields, args: [...fields.args] }), invalidAgent);
}
