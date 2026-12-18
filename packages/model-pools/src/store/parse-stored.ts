import * as v from "valibot";
import { MODEL_TIERS } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import { nonEmpty } from "../domain/fields.ts";
import {
  CHECK_FAILURE_CODES,
  SCORE_SOURCES,
  SCORED,
  SKILL_DELIVERIES,
  TRAIT_SOURCES,
  type WorkerAgent,
  type WorkerModel,
} from "../domain/values.ts";
import {
  KEY_HEADERS,
  PROVIDER_AUTH_MODES,
  PROVIDER_WIRES,
  type OrchestratorProvider,
} from "../domain/orchestrator-providers.ts";
import type { AgentModelsTable, AgentsTable, OrchestratorProvidersTable } from "./schema.ts";

const instant = v.pipe(
  v.string(),
  v.transform((text) => new Date(text)),
  v.check((date) => !Number.isNaN(date.getTime()), "must be an ISO date"),
);

const checkResult = v.variant("ok", [
  v.object({ ok: v.literal(true), at: instant }),
  v.object({
    ok: v.literal(false),
    at: instant,
    code: v.picklist(CHECK_FAILURE_CODES),
    message: v.string(),
  }),
]);

const positiveInteger = v.pipe(v.number(), v.integer(), v.minValue(1));
const nonNegative = v.pipe(v.number(), v.finite(), v.minValue(0));
const score = v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1));

const agentRow = v.object({
  command: v.pipe(
    v.string(),
    v.check((text) => nonEmpty(text), "must be a non-empty string"),
  ),
  skill_delivery: v.picklist(SKILL_DELIVERIES),
  session_limit: positiveInteger,
  enabled: v.pipe(
    v.picklist([0, 1]),
    v.transform((flag) => flag === 1),
  ),
});

const argsJson = v.array(v.string());

const modelData = v.object({
  enabled: v.boolean(),
  available: v.boolean(),
  thinkingLevels: v.array(v.string()),
  cost: v.object({
    input: v.exactOptional(nonNegative),
    output: v.exactOptional(nonNegative),
    cacheRead: v.exactOptional(nonNegative),
    cacheWrite: v.exactOptional(nonNegative),
  }),
  tier: v.exactOptional(v.picklist(MODEL_TIERS)),
  tierSource: v.exactOptional(v.picklist(SCORE_SOURCES)),
  scores: v.exactOptional(v.record(v.picklist(SCORED), score)),
  scoresSource: v.exactOptional(v.picklist(SCORE_SOURCES)),
  breaksCache: v.exactOptional(v.boolean()),
  breaksCacheSource: v.exactOptional(v.picklist(TRAIT_SOURCES)),
  sessionLimit: v.exactOptional(positiveInteger),
});

function corrupt(owner: string, issues: readonly v.BaseIssue<unknown>[]): Error {
  const detail = issues.map((i) => `${v.getDotPath(i) ?? "data"}: ${i.message}`).join("; ");
  return new Error(`corrupt ${owner}: ${detail}`);
}

/** Parses a stored agent row; throws `corrupt agent <id>: …` on any defect. */
export function parseStoredAgent(row: AgentsTable): WorkerAgent {
  const owner = `agent ${row.id}`;
  const parsed = v.safeParse(agentRow, row);
  if (!parsed.success) throw corrupt(owner, parsed.issues);
  const { skill_delivery: skillDelivery, session_limit: limit } = parsed.output;
  const lastCheck =
    row.last_check === null
      ? null
      : parseStoredJson(checkResult, row.last_check, `${owner}: last_check`);
  return {
    id: storedId("agent", owner, row.id),
    command: parsed.output.command,
    args: parseStoredJson(argsJson, row.args, `${owner}: args`),
    skillDelivery,
    sessionLimit: limit,
    enabled: parsed.output.enabled,
    ...(lastCheck === null ? {} : { lastCheck }),
  };
}

/** Parses a stored model row; throws `corrupt model <agent>/<model>: …` on any defect. */
export function parseStoredModel(row: AgentModelsTable): WorkerModel {
  const owner = `model ${row.agent_id}/${row.model_id}`;
  const agentId = storedId("agent", owner, row.agent_id);
  const data = parseStoredJson(modelData, row.data, owner);
  return { ref: { agentId, modelId: row.model_id }, ...data };
}

const providerData = v.variant("kind", [
  v.object({ kind: v.literal("builtin"), name: v.string() }),
  v.object({
    kind: v.literal("custom"),
    name: v.string(),
    wire: v.picklist(PROVIDER_WIRES),
    baseUrl: v.string(),
    headers: v.record(v.string(), v.string()),
    auth: v.picklist(PROVIDER_AUTH_MODES),
    keyHeader: v.picklist(KEY_HEADERS),
    models: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        contextWindow: positiveInteger,
        maxTokens: positiveInteger,
        reasoning: v.boolean(),
      }),
    ),
  }),
]);

/** Parses a stored provider row; throws `corrupt provider <id>: …` on any defect. */
export function parseStoredProvider(row: OrchestratorProvidersTable): OrchestratorProvider {
  const data = parseStoredJson(providerData, row.data, `provider ${row.id}`);
  return { ...data, id: row.id };
}
