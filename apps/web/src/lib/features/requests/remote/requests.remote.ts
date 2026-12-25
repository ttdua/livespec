import { error, invalid } from "@sveltejs/kit";
import { form, getRequestEvent, query, requested } from "$app/server";
import { parseId, type RequestId } from "@livespec/contracts";
import { getItem, watchItems } from "#lib/features/dialogs/index.ts";
import { waitingForYou } from "#lib/features/shell/index.ts";
import { RequestViewsToken } from "#lib/server/composition/tokens.ts";
import { messageRefusal, submittedAnswerRefusal } from "../domain.ts";
import { answerFormSchema, requestIdSchema } from "../schemas/answer.schema.ts";
import { discussionFormSchema } from "../schemas/discussion.schema.ts";

/** Live streams of one page: one per 32 open dialogs. */
const WATCH_LIMIT = 4;

const views = () => getRequestEvent().locals.scope.resolve(RequestViewsToken);

const notFound = (): never => error(404, "Request not found");

function requestIdOf(raw: string): RequestId {
  const id = parseId("request", raw);
  return id.ok ? id.value : notFound();
}

/** The whole dialog of a request but its discussion; 404 when there is no such request. */
export const getRequest = query(
  requestIdSchema,
  async (id) => (await views().view(requestIdOf(id))) ?? notFound(),
);

/** The discussion of a request; 404 when there is no such request. */
export const getDiscussion = query(
  requestIdSchema,
  async (id) => (await views().discussion(requestIdOf(id))) ?? notFound(),
);

/**
 * Answers a request or requests changes. The response carries the new request and item, and
 * reconnects the open item streams and the waiting count. A refusal is an issue.
 */
export const answerRequest = form(answerFormSchema, async (data, issue) => {
  const answered = await views().answer(data);
  if (!answered.ok) {
    if (answered.error.code === "request-not-found") notFound();
    const { path, message } = submittedAnswerRefusal(answered.error, data.choice);
    invalid(path === undefined ? message : issue[path](message));
  }
  void getRequest(data.id).refresh();
  void getItem({ kind: "request", id: data.id }).refresh();
  void waitingForYou(answered.value.projectId).reconnect();
  await requested(watchItems, WATCH_LIMIT).reconnectAll();
});

/**
 * Stores a message for the asking agent; it does not answer. The response carries the new
 * discussion and reconnects the open item streams. A refusal is an issue.
 */
export const sendDiscussion = form(discussionFormSchema, async (data, issue) => {
  const stored = await views().discuss(data);
  if (!stored.ok) {
    if (stored.error.code === "request-not-found") notFound();
    const { path, message } = messageRefusal(stored.error.code);
    invalid(path === undefined ? message : issue[path](message));
  }
  void getDiscussion(data.id).refresh();
  await requested(watchItems, WATCH_LIMIT).reconnectAll();
});
