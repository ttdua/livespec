import { error } from "@sveltejs/kit";
import { getRequestEvent, query } from "$app/server";
import { parseId } from "@livespec/contracts";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { AttentionSourceToken, EventBusToken } from "#lib/server/composition/tokens.ts";
import { projectIdSchema } from "../schemas/project-id.schema.ts";
import { waitingCounts } from "../server/attention.service.ts";

export const waitingForYou = query.live(projectIdSchema, async (raw) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const id = parseId("project", raw);
  if (!id.ok) error(404, "Project not found");
  const scope = await appScope();
  return waitingCounts(
    scope.resolve(AttentionSourceToken),
    scope.resolve(EventBusToken),
    id.value,
    abort,
  );
});
