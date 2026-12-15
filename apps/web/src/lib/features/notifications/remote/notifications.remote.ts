import { error } from "@sveltejs/kit";
import { getRequestEvent, query } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import {
  BrowserFeedsToken,
  EventBusToken,
  WaitingRequestsToken,
} from "#lib/server/composition/tokens.ts";
import { projectIdSchema } from "#lib/features/shell/schemas/project-id.schema.ts";
import { parseFeedProjectId } from "../server/feed-project-id.ts";
import { newlyWaitingStream } from "../server/newly-waiting-feed.ts";

export const newlyWaiting = query.live(projectIdSchema, async (raw) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const id = parseFeedProjectId(raw);
  if (id === undefined) error(404, "Project not found");
  const scope = await appScope();
  return newlyWaitingStream(
    {
      waiting: scope.resolve(WaitingRequestsToken),
      bus: scope.resolve(EventBusToken),
      feeds: scope.resolve(BrowserFeedsToken),
    },
    id,
    abort,
  );
});
