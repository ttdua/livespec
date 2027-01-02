import { singleton, type Registry } from "@livespec/di";
import { createRequestViews } from "#lib/features/requests/server/request-views.service.ts";
import { runProgressOf } from "#lib/features/requests/server/run-progress.ts";
import { RequestsToken, RequestViewsToken, UnitsToken, UserAnswersToken } from "./tokens.ts";

/** Binds the reads and commands of the request dialog over the requests service. */
export function bindRequestDialog(registry: Registry): Registry {
  return registry.bind(
    RequestViewsToken,
    singleton((r) =>
      createRequestViews({
        requests: r.resolve(RequestsToken),
        answers: r.resolve(UserAnswersToken),
        progressOf: runProgressOf(r.resolve(UnitsToken)),
      }),
    ),
  );
}
