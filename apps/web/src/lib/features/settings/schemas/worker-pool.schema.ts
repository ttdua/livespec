import { MODEL_TIERS } from "@livespec/contracts";
import type { SkillDelivery } from "@livespec/model-pools";
import * as v from "valibot";
import {
  COMMAND_MESSAGE,
  CUSTOM_RUNTIME_KEY,
  SCORE_MESSAGE,
  SCORED_TAGS,
  WHOLE_NUMBER_MESSAGE,
} from "../domain/worker-pool.ts";
import { lineList, switchTarget, wholeNumber } from "./fields.ts";

export const DELIVERIES = [
  "flag",
  "project-dir",
  "inline",
] as const satisfies readonly SkillDelivery[];

const agentId = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
const modelId = v.pipe(v.string(), v.minLength(1), v.maxLength(256));
const command = v.pipe(v.string(), v.trim(), v.maxLength(2048));

/** A known runtime by its profile name, or `CUSTOM_RUNTIME_KEY`, which needs the fields that describe it. */
export const runtimeAddSchema = v.pipe(
  v.object({
    runtime: agentId,
    id: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(64))),
    command: v.optional(command),
    args: lineList,
    skillDelivery: v.optional(v.picklist(DELIVERIES)),
    sessionLimit: v.optional(wholeNumber),
  }),
  v.forward(
    v.partialCheck(
      [["runtime"], ["id"]],
      (input) => input.runtime !== CUSTOM_RUNTIME_KEY || (input.id ?? "") !== "",
      "must be a valid agent id",
    ),
    ["id"],
  ),
  v.forward(
    v.partialCheck(
      [["runtime"], ["command"]],
      (input) => input.runtime !== CUSTOM_RUNTIME_KEY || (input.command ?? "") !== "",
      COMMAND_MESSAGE,
    ),
    ["command"],
  ),
  v.forward(
    v.partialCheck(
      [["runtime"], ["skillDelivery"]],
      (input) => input.runtime !== CUSTOM_RUNTIME_KEY || input.skillDelivery !== undefined,
      `must be one of ${DELIVERIES.join(", ")}`,
    ),
    ["skillDelivery"],
  ),
  v.forward(
    v.partialCheck(
      [["runtime"], ["sessionLimit"]],
      (input) => input.runtime !== CUSTOM_RUNTIME_KEY || input.sessionLimit !== undefined,
      WHOLE_NUMBER_MESSAGE,
    ),
    ["sessionLimit"],
  ),
);
export type RuntimeAddForm = v.InferOutput<typeof runtimeAddSchema>;

/** An absent command or limit is validated as empty, so it is refused with the field's message. */
export const runtimeEditSchema = v.object({
  agentId,
  command: v.optional(v.pipe(command, v.nonEmpty(COMMAND_MESSAGE)), ""),
  args: lineList,
  skillDelivery: v.picklist(DELIVERIES),
  sessionLimit: v.optional(wholeNumber, 0),
});
export type RuntimeEditForm = v.InferOutput<typeof runtimeEditSchema>;

export const runtimeSwitchSchema = v.object({ agentId, enabled: switchTarget });

export const agentIdFormSchema = v.object({ agentId });

const shownValues = v.object({
  enabled: v.boolean(),
  tier: v.nullable(v.picklist(MODEL_TIERS)),
  sessionLimit: v.nullable(v.number()),
  breaksCache: v.nullable(v.boolean()),
  scores: v.record(v.picklist(SCORED_TAGS), v.number()),
});

const score = v.pipe(
  v.number(SCORE_MESSAGE),
  v.minValue(0, SCORE_MESSAGE),
  v.maxValue(1, SCORE_MESSAGE),
);

/** `shown` is the JSON of the values the form was opened with. */
export const modelFormSchema = v.object({
  agentId,
  modelId,
  shown: v.pipe(v.string(), v.parseJson(), shownValues),
  enabled: v.optional(v.boolean(), false),
  tier: v.picklist(["", ...MODEL_TIERS]),
  sessionLimit: v.optional(wholeNumber),
  breaksCache: v.picklist(["", "true", "false"]),
  scores: v.optional(
    v.array(v.object({ tag: v.picklist(SCORED_TAGS), value: v.optional(score) })),
    [],
  ),
});
export type ModelForm = v.InferOutput<typeof modelFormSchema>;
