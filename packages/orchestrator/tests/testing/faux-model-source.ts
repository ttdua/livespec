import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider, type FauxResponseStep } from "@earendil-works/pi-ai/providers/faux";
import { err, ok } from "@livespec/contracts";
import { isolatedAuthContext } from "../../src/runtime/auth.ts";
import {
  modelUnavailable,
  type ModelUnavailableReason,
  type OrchestratorModelSource,
} from "../../src/runtime/model-source.ts";

/** The agent id a fake project model names, as in `pi-ai`/`acme/router-1`. */
export const FAUX_AGENT = "pi-ai";
export const FAUX_PROVIDER = "faux";

/**
 * A model source over pi-ai's faux provider: every id in `models` is served by provider `faux`
 * with the scripted answers, built with the isolated auth context. `unavailable(reason)` makes
 * `check` refuse every model until it is called with `undefined`.
 */
export function fauxModelSource(options: {
  models: readonly string[];
  script?: readonly FauxResponseStep[];
}) {
  const faux = fauxProvider({
    provider: FAUX_PROVIDER,
    models: options.models.map((id) => ({ id })),
  });
  faux.setResponses([...(options.script ?? [])]);
  const models = createModels({ authContext: isolatedAuthContext });
  models.setProvider(faux.provider);
  let refusal: ModelUnavailableReason | undefined;

  const source: OrchestratorModelSource = {
    models: () => models,
    async check(ref) {
      if (refusal !== undefined) return err(modelUnavailable(refusal));
      if (ref.agentId !== FAUX_AGENT) return err(modelUnavailable("unknown-provider"));
      if (!options.models.includes(ref.modelId)) return err(modelUnavailable("not-in-pool"));
      return ok({ provider: FAUX_PROVIDER, modelId: ref.modelId });
    },
  };
  return {
    source,
    faux,
    unavailable(reason: ModelUnavailableReason | undefined) {
      refusal = reason;
    },
  };
}

export type FauxModelSource = ReturnType<typeof fauxModelSource>;
