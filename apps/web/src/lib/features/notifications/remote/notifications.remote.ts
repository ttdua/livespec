import { error } from "@sveltejs/kit";
import { command, getRequestEvent, query } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import {
  BrowserFeedsToken,
  EventBusToken,
  WaitingRequestsToken,
} from "#lib/server/composition/tokens.ts";
import { feedArgSchema } from "../schemas/feed.schema.ts";
import { parseFeedProjectId } from "../server/feed-project-id.ts";
import { newlyWaitingStream } from "../server/newly-waiting-feed.ts";

export const newlyWaiting = query.live(feedArgSchema, async ({ projectId, leaseId }) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const id = parseFeedProjectId(projectId);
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
    leaseId,
  );
});

// No refresh: releasing a lease changes server state no query reads (it only gates desktop notifications).
export const leaveNewlyWaiting = command(feedArgSchema, async ({ projectId, leaseId }) => {
  if (parseFeedProjectId(projectId) === undefined) error(404, "Project not found");
  const scope = await appScope();
  scope.resolve(BrowserFeedsToken).release(leaseId);
});
