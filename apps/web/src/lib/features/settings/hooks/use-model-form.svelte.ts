import { saveWorkerModel } from "../remote/worker-pool.remote.ts";
import { selectValuesOf } from "../domain/format.ts";
import { modelFormSchema } from "../schemas/worker-pool.schema.ts";
import type { ModelValues } from "../domain/worker-pool.ts";
import type { ModelView } from "../settings.types.ts";
import { coveredForm } from "./pool-mutations.ts";

export type ModelSaveHandle = ReturnType<typeof saveWorkerModel.for>;

export interface ModelFormHook {
  /** The values the form was opened with; they do not follow live data. */
  readonly copy: ModelValues;
  /** What the tier and cache selects start with. */
  readonly selects: ReturnType<typeof selectValuesOf>;
  readonly form: ModelSaveHandle;
}

let openings = 0;

/**
 * The edit form of one opening: it copies the values of `model` once, so the save can tell what the
 * user changed. `saved` is called after an accepted save.
 */
export function useModelForm(model: ModelView, saved: () => void): ModelFormHook {
  const { agentId, modelId, enabled, tier, sessionLimit, breaksCache, scores } = model;
  const key = `${agentId}/${modelId}#${++openings}`;
  const form = coveredForm(saveWorkerModel.for(key).preflight(modelFormSchema), { saved });
  return {
    copy: { enabled, tier, sessionLimit, breaksCache, scores: { ...scores } },
    selects: selectValuesOf({ tier, breaksCache }),
    form,
  };
}
