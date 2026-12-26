import { error, invalid } from "@sveltejs/kit";
import { command, form, getRequestEvent, query, requested } from "$app/server";
import type { ProjectId } from "@livespec/contracts";
import { boardProject } from "#lib/features/board/server/board-guard.ts";
import { projectIdSchema } from "#lib/features/shell/domain.ts";
import { WINDOW_PAGES } from "../domain/window.ts";
import { appScope } from "#lib/server/composition/app-scope.ts";
import {
  ChatServiceToken,
  ChatVersionsToken,
  ProjectsToken,
} from "#lib/server/composition/tokens.ts";
import {
  answerQuestionSchema,
  messagesArgSchema,
  redirectSchema,
  searchArgSchema,
  sendSchema,
} from "../schemas/chat.schema.ts";
import { redirectTargetOf, threadOf } from "../server/chat-input.ts";
import type { ChatService } from "../server/chat.service.ts";
import { redirectStatus } from "../server/chat-status.ts";

/** Live streams of one chat per page. */
const LIVE_LIMIT = 1;
/** `getMessages` pages one send refreshes at most. */
const NEWEST_LIMIT = 1;

const scope = () => getRequestEvent().locals.scope;

/** The project id of `raw`; 404 when it is no project. */
async function projectOf(
  raw: string,
  projects = scope().resolve(ProjectsToken),
): Promise<ProjectId> {
  const id = await boardProject(raw, projects);
  if (id === null) error(404, "Project not found");
  return id;
}

export const getMessages = query(messagesArgSchema, async ({ projectId, cursor, direction }) => {
  const s = scope();
  const id = await projectOf(projectId, s.resolve(ProjectsToken));
  const page = await s.resolve(ChatServiceToken).messages(id, {
    ...(cursor === undefined ? {} : { cursor }),
    ...(direction === undefined ? {} : { direction }),
  });
  if (!page.ok) error(400, page.error.message);
  return page.value;
});

/** The id of the project's newest message; `null` for an empty chat. */
export const getNewestId = query(projectIdSchema, async (raw) => {
  const s = scope();
  return s.resolve(ChatServiceToken).newestId(await projectOf(raw, s.resolve(ProjectsToken)));
});

/** Live versions of the chat; the page refreshes what each version covers. Never message content. */
export const watchChat = query.live(projectIdSchema, async (raw) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const app = await appScope();
  const id = await projectOf(raw, app.resolve(ProjectsToken));
  return app.resolve(ChatVersionsToken).watch(id, abort);
});

export const getRelated = query(projectIdSchema, async (raw) => {
  const s = scope();
  return s.resolve(ChatServiceToken).related(await projectOf(raw, s.resolve(ProjectsToken)));
});

export const searchRefs = query(searchArgSchema, async ({ projectId, text }) => {
  const s = scope();
  const id = await projectOf(projectId, s.resolve(ProjectsToken));
  return s.resolve(ChatServiceToken).searchRefs(id, text);
});

export const searchForge = query(searchArgSchema, async ({ projectId, text }) => {
  const s = scope();
  const id = await projectOf(projectId, s.resolve(ProjectsToken));
  return s.resolve(ChatServiceToken).searchForge(id, text);
});

/**
 * Stores the message, refreshes the one `getMessages` page the client names and reconnects the live
 * stream; further pages fail on the client. A failed refresh does not fail the send.
 */
export const sendMessage = form(sendSchema, async (input, issue) => {
  const s = scope();
  const id = await projectOf(input.projectId, s.resolve(ProjectsToken));
  const thread = threadOf(input.thread);
  const sent = await s.resolve(ChatServiceToken).send(id, {
    text: input.text,
    key: input.key,
    ...(thread === undefined ? {} : { thread }),
    ...(input.replyTo === undefined || input.replyTo === "" ? {} : { replyTo: input.replyTo }),
  });
  if (!sent.ok) {
    if (sent.error.details?.["issue"] === "text") invalid(issue.text(sent.error.message));
    error(400, sent.error.message);
  }
  await requested(getMessages, NEWEST_LIMIT).refreshAll();
  await requested(watchChat, LIVE_LIMIT).reconnectAll();
  return { id: sent.value.message.id };
});

/**
 * The routing in force after `routed`, with the loaded pages refreshed and the live stream
 * reconnected in this response. A refusal throws an HTTP error with its code as the message.
 */
async function refreshedRouting(routed: Awaited<ReturnType<ChatService["redirect"]>>) {
  if (!routed.ok) error(redirectStatus(routed.error.code), routed.error.code);
  await requested(getMessages, WINDOW_PAGES).refreshAll();
  await requested(watchChat, LIVE_LIMIT).reconnectAll();
  return routed.value;
}

/** Redirects a routed message; the client overrides the line, the response refreshes the loaded pages. */
export const redirectMessage = command(redirectSchema, async (input) => {
  const s = scope();
  const id = await projectOf(input.projectId, s.resolve(ProjectsToken));
  const target = redirectTargetOf(input.target);
  if (!target.ok) error(404, target.error.message);
  const redirected = await s.resolve(ChatServiceToken).redirect(id, input.messageId, target.value);
  return refreshedRouting(redirected);
});

/** Settles a question with one of its choices; refreshes as `redirectMessage` does. */
export const answerQuestion = command(answerQuestionSchema, async (input) => {
  const s = scope();
  const id = await projectOf(input.projectId, s.resolve(ProjectsToken));
  const answered = await s.resolve(ChatServiceToken).answer(id, input.questionId, input.choice);
  return refreshedRouting(answered);
});
