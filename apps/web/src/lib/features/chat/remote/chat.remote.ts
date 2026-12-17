import { error, invalid } from "@sveltejs/kit";
import { command, form, getRequestEvent, query, requested } from "$app/server";
import { parseId, type ProjectId } from "@livespec/contracts";
import type { RedirectTarget } from "@livespec/orchestrator";
import { boardProject } from "#lib/features/board/server/board-guard.ts";
import { projectIdSchema } from "#lib/features/shell/domain.ts";
import { appScope } from "#lib/server/composition/app-scope.ts";
import {
  ChatServiceToken,
  ChatVersionsToken,
  ProjectsToken,
} from "#lib/server/composition/tokens.ts";
import {
  messagesArgSchema,
  redirectSchema,
  searchArgSchema,
  sendSchema,
} from "../schemas/chat.schema.ts";
import { redirectStatus } from "../server/chat-status.ts";

/** Live streams of one chat per page. */
const LIVE_LIMIT = 1;
/** Loaded pages of one chat: the first plus the older ones the user scrolled to. */
const PAGES_LIMIT = 50;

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

export const getMessages = query(messagesArgSchema, async ({ projectId, cursor }) => {
  const s = scope();
  const id = await projectOf(projectId, s.resolve(ProjectsToken));
  const page = await s.resolve(ChatServiceToken).messages(id, cursor);
  if (!page.ok) error(400, page.error.message);
  return page.value;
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

const threadOf = (field: string | undefined) => {
  if (field === undefined || field === "") return undefined;
  const [kind, id] = field.split(":");
  return { kind: kind === "shaping" ? ("shaping" as const) : ("change" as const), id: id ?? "" };
};

/** Stores the message; the response carries the refreshed first page and a reconnected live stream. */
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
  void getMessages({ projectId: input.projectId }).refresh();
  await requested(watchChat, LIVE_LIMIT).reconnectAll();
  return { id: sent.value.message.id };
});

function targetOf(raw: {
  decision: string;
  changeId?: string;
  shapingId?: string;
  title?: string;
}): RedirectTarget {
  if (raw.decision === "reply") return { decision: "reply" };
  if (raw.decision === "attach") {
    const changeId = parseId("change", raw.changeId ?? "");
    if (!changeId.ok) error(404, "Change not found");
    return { decision: "attach", changeId: changeId.value };
  }
  if (raw.shapingId !== undefined) {
    const shapingId = parseId("shaping", raw.shapingId);
    if (!shapingId.ok) error(404, "Shaping not found");
    return { decision: "shape", shapingId: shapingId.value };
  }
  return { decision: "shape", title: raw.title ?? "" };
}

/** Redirects a routed message; the client overrides the line, the response refreshes the loaded pages. */
export const redirectMessage = command(redirectSchema, async (input) => {
  const s = scope();
  const id = await projectOf(input.projectId, s.resolve(ProjectsToken));
  const redirected = await s
    .resolve(ChatServiceToken)
    .redirect(id, input.messageId, targetOf(input.target));
  if (!redirected.ok) error(redirectStatus(redirected.error.code), redirected.error.code);
  await requested(getMessages, PAGES_LIMIT).refreshAll();
  await requested(watchChat, LIVE_LIMIT).reconnectAll();
  return redirected.value;
});
