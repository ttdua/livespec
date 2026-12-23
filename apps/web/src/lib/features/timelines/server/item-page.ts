import type { ChangesService } from "@livespec/changes";
import { parseId } from "@livespec/contracts";
import type { ShapingsService } from "@livespec/shapings";
import type { TimelineRef } from "../domain.ts";

export type ItemPageDeps = Readonly<{
  changes: Pick<ChangesService, "get">;
  shapings: Pick<ShapingsService, "get">;
}>;

async function projectOf(
  { changes, shapings }: ItemPageDeps,
  ref: TimelineRef,
): Promise<string | undefined> {
  if (ref.kind === "change") {
    const id = parseId("change", ref.id);
    const found = id.ok ? await changes.get(id.value) : undefined;
    return found?.ok === true ? found.value.projectId : undefined;
  }
  const id = parseId("shaping", ref.id);
  const found = id.ok ? await shapings.get(id.value) : undefined;
  return found?.ok === true ? found.value.projectId : undefined;
}

/**
 * The view of the project with the dialog of its change or Shaping open; `undefined` when the
 * project has no such item.
 */
export async function itemPageUrl(
  deps: ItemPageDeps,
  { projectId, kind, id }: TimelineRef & Readonly<{ projectId: string }>,
): Promise<string | undefined> {
  if ((await projectOf(deps, { kind, id })) !== projectId) return undefined;
  const view = kind === "change" ? "" : "/shapings";
  return `/projects/${projectId}${view}?d=${kind}:${id}`;
}
