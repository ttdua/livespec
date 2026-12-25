import { err, isOneOf, ok, parseId, type AgentId, type Result } from "@livespec/contracts";
import { isPositiveInteger, isStringArray, nonEmpty } from "./fields.ts";
import { IssueCollector, invalidAgent, type InvalidAgent } from "./issues.ts";
import {
  PI_AI_AGENT_ID,
  SKILL_DELIVERIES,
  type AgentPatch,
  type NewAgentInput,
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
 * Validates the editable fields and returns them narrowed, or `undefined` after
 * reporting every defect to `c`.
 */
function checkFields(c: IssueCollector, f: AgentFields): CheckedFields | undefined {
  const { command, args, skillDelivery, sessionLimit, enabled } = f;
  if (!nonEmpty(command)) c.at("command", "must be a non-empty string");
  if (!isStringArray(args)) c.at("args", "must be an array of strings");
  if (!isOneOf(SKILL_DELIVERIES, skillDelivery)) {
    c.at("skillDelivery", `must be one of ${SKILL_DELIVERIES.join(", ")}`);
  }
  if (!isPositiveInteger(sessionLimit)) c.at("sessionLimit", "must be an integer of at least 1");
  if (typeof enabled !== "boolean") c.at("enabled", "must be a boolean");
  if (
    !nonEmpty(command) ||
    !isStringArray(args) ||
    !isOneOf(SKILL_DELIVERIES, skillDelivery) ||
    !isPositiveInteger(sessionLimit) ||
    typeof enabled !== "boolean"
  ) {
    return undefined;
  }
  return { command, args: [...args], skillDelivery, sessionLimit, enabled };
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
  if (id === undefined || fields === undefined) return err(invalidAgent(c.issues));
  return ok({ ...fields, id });
}

/** Whether both start the same process: equal commands and equal arguments in the same order. */
export function sameCommandLine(
  a: Pick<WorkerAgent, "command" | "args">,
  b: Pick<WorkerAgent, "command" | "args">,
): boolean {
  return (
    a.command === b.command &&
    a.args.length === b.args.length &&
    a.args.every((arg, i) => arg === b.args[i])
  );
}

/**
 * Applies the patch to the agent. Another command or other arguments drop `lastCheck`, which was
 * the result of the earlier command line.
 */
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
  if (fields === undefined) return err(invalidAgent(c.issues));
  const next = { ...agent, ...fields };
  if (sameCommandLine(agent, next)) return ok(next);
  const { lastCheck: _replaced, ...unchecked } = next;
  return ok(unchecked);
}
