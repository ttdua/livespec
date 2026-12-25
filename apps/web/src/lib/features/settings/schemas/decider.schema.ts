import type { DeciderStrategy } from "@livespec/decider-system-one";
import * as v from "valibot";
import { switchTarget, wholeNumber } from "./fields.ts";

export const STRATEGIES = ["ordered", "round-robin", "random"] as const satisfies DeciderStrategy[];

const text = v.pipe(v.string(), v.maxLength(2048));
const id = v.pipe(v.string(), v.maxLength(64));

/** Add an entry, or edit it when `originalId` is sent; the decider list validates the fields. */
export const deciderEntrySchema = v.object({
  originalId: v.optional(id),
  id,
  url: text,
  model: text,
  keyEnv: text,
  timeoutMs: v.optional(wholeNumber, 0),
});
export type DeciderEntryForm = v.InferOutput<typeof deciderEntrySchema>;

export const deciderMoveSchema = v.object({ id, direction: v.picklist(["up", "down"]) });

export const deciderSwitchSchema = v.object({ id, enabled: switchTarget });

export const deciderIdSchema = v.object({ id });

export const strategySchema = v.object({ strategy: v.picklist(STRATEGIES) });
