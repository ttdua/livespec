import {
  domainError,
  err,
  ok,
  type CreateSessionRequest,
  type DomainError,
  type Effort,
  type McpServerSpec,
  type ModelRef,
  type Result,
} from "@livespec/contracts";
import { renderRolePrompt } from "@livespec/prompts";
import type { WorkerAgent } from "@livespec/model-pools";
import { READ_ONLY_ROLES, WRITE_TOOLS } from "../domain/roles.ts";
import { sessionSecrets } from "../domain/session-secrets.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";

export type Assembled = {
  readonly request: CreateSessionRequest;
  /** Shown in the session's activity; names servers and reasons only. */
  readonly warnings: readonly string[];
  /** Values the servers were given, to be masked in what the agent reports. */
  readonly secrets: readonly string[];
};

type Target = {
  readonly rec: SessionRecord;
  readonly agent: WorkerAgent;
  readonly model: ModelRef;
  readonly effort: Effort;
};

const unavailable = (message: string): DomainError<"unavailable"> =>
  domainError("unavailable", message);

function personaOf(rec: SessionRecord): string | undefined {
  if (rec.work.kind !== "reviewer") return undefined;
  return rec.work.persona ?? "whole-change";
}

/** Plans servers and skills, renders the preamble and issues the token; revokes it on failure. */
export async function assemble(
  core: PoolCore,
  t: Target,
  origin: string,
): Promise<Result<Assembled, DomainError<"unavailable">>> {
  const { deps } = core;
  const { rec, agent } = t;
  const profile = deps.profiles.forAgent(agent);
  if (profile.runtimeReport !== undefined) {
    await deps.mcp.reportRuntimeTools(agent.id, profile.runtimeReport);
  }
  const plan = await deps.mcp.planSession({
    projectId: rec.projectId,
    agentId: agent.id,
    role: rec.role,
    ...(rec.phaseKind === null ? {} : { phaseKind: rec.phaseKind }),
    baseTools: [],
  });
  if (!plan.ok) return err(unavailable(`session plan failed: ${plan.error.code}`));
  const delivery = profile.skillDelivery ?? agent.skillDelivery;
  const prepared = await deps.skills.prepareSession({
    sessionId: rec.id,
    projectId: rec.projectId,
    agentId: agent.id,
    role: rec.role,
    ...(rec.phaseKind === null ? {} : { phaseKind: rec.phaseKind }),
    ...(rec.pack === null ? {} : { pack: rec.pack }),
    delivery,
    worktreeDir: rec.cwd,
  });
  if (!prepared.ok) return err(unavailable(`skill preparation failed: ${prepared.error.code}`));
  const corePath = await deps.coreSkills.pathFor(rec.role);
  const persona = personaOf(rec);
  const prompt = renderRolePrompt({
    role: rec.role,
    ...(persona === undefined ? {} : { persona }),
    coreSkillPath: corePath,
  });
  if (!prompt.ok) return err(unavailable("the role prompt could not be rendered"));
  const inline = delivery === "inline" && prepared.value.inlineText.length > 0;
  const preamble = inline ? `${prompt.value}\n\n${prepared.value.inlineText}` : prompt.value;
  const token = deps.tokens.issue({
    sessionId: rec.id,
    projectId: rec.projectId,
    subject: rec.subject,
    role: rec.role,
    taskId: rec.taskId,
  });
  if (!token.ok) return err(unavailable("the session token could not be issued"));
  const livespec: McpServerSpec = {
    transport: "http",
    name: "livespec",
    url: `${origin}/mcp`,
    headers: { Authorization: `Bearer ${token.value}` },
  };
  const excluded = [
    ...plan.value.excludeTools,
    ...(READ_ONLY_ROLES.includes(rec.role) ? WRITE_TOOLS : []),
  ];
  const request: CreateSessionRequest = {
    sessionId: rec.id,
    agentId: agent.id,
    model: t.model,
    effort: t.effort,
    cwd: rec.cwd,
    role: rec.role,
    tools: [],
    skillPaths: prepared.value.skillPaths,
    mcpServers: [...plan.value.mcpServers, livespec],
    excludeTools: [...new Set(excluded)],
    preamble,
  };
  const warnings = plan.value.skipped.map((s) => `server ${s.name} skipped: ${s.reason}`);
  return ok({ request, warnings, secrets: sessionSecrets(request.mcpServers) });
}
