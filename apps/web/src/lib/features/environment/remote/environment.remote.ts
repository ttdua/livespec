import { getRequestEvent, query } from "$app/server";
import { EnvironmentProbeToken } from "#lib/server/composition/tokens.ts";
import { environmentReport } from "../server/environment.ts";

export const getEnvironment = query(async () => {
  const probe = getRequestEvent().locals.scope.resolve(EnvironmentProbeToken);
  return environmentReport(await probe.gitVersion(), process.platform);
});
