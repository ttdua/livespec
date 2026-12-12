import * as v from "valibot";
import { MODEL_TIERS, parseId, type AgentId } from "@livespec/contracts";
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
import type { AgentModelsTable, AgentsTable } from "./schema.ts";

const agentId = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }): AgentId => {
    const parsed = parseId("agent", dataset.value);
    if (parsed.ok) return parsed.value;
    addIssue({ message: "must be a valid agent id" });
    return NEVER;
  }),
);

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
  id: agentId,
  command: v.pipe(
    v.string(),
    v.check((text) => nonEmpty(text), "must be a non-empty string"),
  ),
  args: v.pipe(v.string(), v.parseJson(), v.array(v.string())),
  skill_delivery: v.picklist(SKILL_DELIVERIES),
  session_limit: positiveInteger,
  enabled: v.pipe(
    v.picklist([0, 1]),
    v.transform((flag) => flag === 1),
  ),
  last_check: v.nullable(v.pipe(v.string(), v.parseJson(), checkResult)),
});

const modelData = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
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
  }),
);

function corrupt(owner: string, issues: readonly v.BaseIssue<unknown>[]): Error {
  const detail = issues.map((i) => `${v.getDotPath(i) ?? "data"}: ${i.message}`).join("; ");
  return new Error(`corrupt ${owner}: ${detail}`);
}

/** Parses a stored agent row; throws `corrupt agent <id>: …` on any defect. */
export function parseStoredAgent(row: AgentsTable): WorkerAgent {
  const parsed = v.safeParse(agentRow, row);
  if (!parsed.success) throw corrupt(`agent ${row.id}`, parsed.issues);
  const {
    last_check: lastCheck,
    skill_delivery: skillDelivery,
    session_limit: limit,
  } = parsed.output;
  return {
    id: parsed.output.id,
    command: parsed.output.command,
    args: parsed.output.args,
    skillDelivery,
    sessionLimit: limit,
    enabled: parsed.output.enabled,
    ...(lastCheck === null ? {} : { lastCheck }),
  };
}

/** Parses a stored model row; throws `corrupt model <agent>/<model>: …` on any defect. */
export function parseStoredModel(row: AgentModelsTable): WorkerModel {
  const owner = `model ${row.agent_id}/${row.model_id}`;
  const id = v.safeParse(agentId, row.agent_id);
  if (!id.success) throw corrupt(owner, id.issues);
  const data = v.safeParse(modelData, row.data);
  if (!data.success) throw corrupt(owner, data.issues);
  return { ref: { agentId: id.output, modelId: row.model_id }, ...data.output };
}
