import type { ChangesService } from "@livespec/changes";
import type { ChangeNames } from "./ports.ts";

/** Reads change names through `ChangesService.listChanges`. */
export function changeNamesFrom(changes: Pick<ChangesService, "listChanges">): ChangeNames {
  return {
    names: async (p) => new Map((await changes.listChanges(p)).map((c) => [c.id, c.name])),
  };
}
