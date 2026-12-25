import type { ProjectId, ShapingId } from "@livespec/contracts";
import type { Shaping } from "@livespec/shapings";
import type { OrchestratorDeps } from "../deps.ts";

/** The longest title of a new Shaping, in characters. */
export const SHAPING_TITLE_MAX = 120;

export const isShapingTitle = (title: string): boolean =>
  title.trim() !== "" && title.length <= SHAPING_TITLE_MAX;

/** The Shaping when it belongs to the project and is neither approved nor declined. */
export async function openShapingOf(
  deps: Pick<OrchestratorDeps, "shapings">,
  projectId: ProjectId,
  id: ShapingId,
): Promise<Shaping | undefined> {
  const shaping = await deps.shapings.get(id);
  if (shaping?.projectId !== projectId) return undefined;
  const { stage } = shaping.state;
  return stage === "approved" || stage === "declined" ? undefined : shaping;
}
