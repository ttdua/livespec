import { parseId, type ProjectId } from "@livespec/contracts";

/** Parses the project id of a live feed; `undefined` when malformed. */
export function parseFeedProjectId(raw: string): ProjectId | undefined {
  const id = parseId("project", raw);
  return id.ok ? id.value : undefined;
}
