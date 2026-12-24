import type { Build } from "../domain/build.ts";
import type { LoopFinding } from "../domain/facts.ts";
import type { FixLoopServiceDeps } from "./deps.ts";

/** The open findings that reopen the build's unit. */
export async function openFindings(
  deps: FixLoopServiceDeps,
  build: Pick<Build, "changeId" | "unitId">,
): Promise<readonly LoopFinding[]> {
  const rounds = await deps.reviews.ofChange(build.changeId);
  return rounds.flatMap((r) => r.findings).filter((f) => f.open && f.unitId === build.unitId);
}
