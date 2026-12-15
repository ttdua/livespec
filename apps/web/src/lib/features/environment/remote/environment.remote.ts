import { getRequestEvent, query } from "$app/server";
import { EnvironmentProbeToken } from "#lib/server/composition/tokens.ts";
import { checkEnvironment } from "../server/check.ts";

export const getEnvironment = query(() =>
  checkEnvironment(getRequestEvent().locals.scope.resolve(EnvironmentProbeToken)),
);
