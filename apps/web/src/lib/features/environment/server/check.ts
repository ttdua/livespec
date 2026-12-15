import { environmentReport, type EnvironmentReport } from "./environment.ts";
import type { EnvironmentProbe } from "./probe.ts";

/** Probes git and reports it with the fix command of the server's platform. */
export async function checkEnvironment(
  probe: EnvironmentProbe,
  platform: NodeJS.Platform = process.platform,
): Promise<EnvironmentReport> {
  return environmentReport(await probe.gitVersion(), platform);
}
