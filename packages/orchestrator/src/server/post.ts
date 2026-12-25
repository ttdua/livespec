import {
  domainError,
  err,
  ok,
  type Async,
  type DomainError,
  type ProjectId,
  type Result,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import {
  validateOrchestratorPost,
  validateUserPost,
  type ChatMessage,
  type ChatThread,
  type ValidPost,
} from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { dispatchUserMessage } from "./thread.ts";

export type UserPostInput = Readonly<{
  projectId: ProjectId;
  text: string;
  thread?: ChatThread;
  replyTo?: string;
  key: string;
}>;

export type OrchestratorPostInput = Readonly<{
  projectId: ProjectId;
  text: string;
  widgets?: readonly string[];
  thread?: ChatThread;
  replyTo?: string;
  key: string;
}>;

const KEY_MAX = 200;

const invalid = (issue: string, message: string) =>
  err(domainError("invalid-message", message, { issue }));

const sameThread = (a: ChatThread | undefined, b: ChatThread | undefined): boolean =>
  a?.kind === b?.kind && a?.id === b?.id;

async function threadBelongsToProject(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  thread: ChatThread,
): Promise<boolean> {
  const found =
    thread.kind === "change"
      ? await deps.changes.get(thread.id)
      : await deps.shapings.get(thread.id);
  return found?.projectId === projectId;
}

/** The thread a post lands in: the reply target's, which an explicit thread must equal. */
async function resolveThread(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  post: ValidPost,
): Promise<Result<ChatThread | undefined, DomainError<"invalid-message">>> {
  let thread = post.thread;
  if (post.replyTo !== undefined) {
    const parent = await deps.chat.get(projectId, post.replyTo);
    if (parent === undefined) return invalid("replyTo", "reply target is not a message here");
    if (thread !== undefined && !sameThread(thread, parent.thread)) {
      return invalid("thread", "thread differs from the reply target's thread");
    }
    thread = parent.thread;
  }
  if (thread !== undefined && !(await threadBelongsToProject(deps, projectId, thread))) {
    return invalid("thread", "thread is not of this project");
  }
  return ok(thread);
}

/** Publishes `chat.message-posted` for a message just stored; call it once per stored message. */
export async function publishPosted(
  deps: Pick<OrchestratorDeps, "bus" | "ids" | "logger">,
  { id, projectId, author, at }: ChatMessage,
): Promise<void> {
  await publishAfterCommit(
    deps.bus,
    [
      {
        id: deps.ids.next("event"),
        type: "chat.message-posted",
        occurredAt: at,
        projectId,
        payload: { messageId: id, author },
      },
    ],
    deps.logger,
  );
}

async function store(
  deps: OrchestratorDeps,
  input: UserPostInput | OrchestratorPostInput,
  author: ChatMessage["author"],
  post: ValidPost,
): Async<{ message: ChatMessage; added: boolean }, "invalid-message"> {
  if (typeof input.key !== "string" || input.key === "" || input.key.length > KEY_MAX) {
    return invalid("key", `key must be 1 to ${KEY_MAX} characters`);
  }
  const resolved = await resolveThread(deps, input.projectId, post);
  if (!resolved.ok) return resolved;
  const thread = resolved.value;
  const stored = await deps.chat.insert({
    projectId: input.projectId,
    author,
    text: post.text,
    references: post.references,
    widgets: post.widgets,
    ...(thread === undefined ? {} : { thread }),
    ...(post.replyTo === undefined ? {} : { replyTo: post.replyTo }),
    key: input.key,
    at: deps.clock.now(),
  });
  if (stored.added) await publishPosted(deps, stored.message);
  return ok(stored);
}

export async function postUserMessage(
  deps: OrchestratorDeps,
  input: UserPostInput,
): Async<ChatMessage, "invalid-message"> {
  const post = validateUserPost(input);
  if (!post.ok) return post;
  const stored = await store(deps, input, "user", post.value);
  if (!stored.ok) return stored;
  // A repeated key stores nothing and dispatches nothing; `start()` repairs a crash before dispatch.
  if (stored.value.added) await dispatchUserMessage(deps, stored.value.message);
  return ok(stored.value.message);
}

export async function postOrchestratorMessage(
  deps: OrchestratorDeps,
  input: OrchestratorPostInput,
): Async<ChatMessage, "invalid-message"> {
  const post = validateOrchestratorPost(input);
  if (!post.ok) return post;
  const stored = await store(deps, input, "orchestrator", post.value);
  return stored.ok ? ok(stored.value.message) : stored;
}
