import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DomainError,
  type ProjectId,
  type Result,
  type ShapingId,
} from "@livespec/contracts";
import { extractChips, parseReference, type Reference } from "@livespec/references";
import type { ChatQuestion } from "./clarification.ts";

export const MAX_TEXT = 20000;
export const MAX_WIDGETS = 20;

export type ChatAuthor = "user" | "orchestrator";

export type ChatThread =
  | { readonly kind: "change"; readonly id: ChangeId }
  | { readonly kind: "shaping"; readonly id: ShapingId };

export type ChatMessage = Readonly<{
  id: string;
  projectId: ProjectId;
  seq: number;
  author: ChatAuthor;
  text: string;
  at: Date;
  references: readonly Reference[];
  widgets: readonly Reference[];
  thread?: ChatThread;
  replyTo?: string;
  /** On an orchestrator message that asks where a user message goes. */
  question?: ChatQuestion;
  /**
   * On a user message: the attempt of the latest question about it; absent when the message is
   * marked handed back at that attempt.
   */
  clarifiedAttempt?: number;
}>;

/** An orchestrator message that asks where a user message goes. */
export type QuestionMessage = ChatMessage & Readonly<{ question: ChatQuestion }>;

export const isQuestion = (message: ChatMessage | undefined): message is QuestionMessage =>
  message?.question !== undefined;

export type NewChatMessage = Readonly<{
  projectId: ProjectId;
  author: ChatAuthor;
  text: string;
  references: readonly Reference[];
  widgets: readonly Reference[];
  thread?: ChatThread;
  replyTo?: string;
  key: string;
  at: Date;
}>;

export type PostInput = Readonly<{
  text: unknown;
  widgets?: unknown;
  thread?: ChatThread;
  replyTo?: string;
}>;

/** The checked parts of a post; the service adds project, author, key and time. */
export type ValidPost = Readonly<{
  text: string;
  references: readonly Reference[];
  widgets: readonly Reference[];
  thread?: ChatThread;
  replyTo?: string;
}>;

type Invalid = Result<never, DomainError<"invalid-message">>;

const REPLY_TO = /^msg-[1-9]\d*$/;

const invalid = (issue: string, message: string): Invalid =>
  err(domainError("invalid-message", message, { issue }));

function checkText(text: unknown): Invalid | undefined {
  if (typeof text !== "string" || text.trim() === "") {
    return invalid("text", "text must not be blank");
  }
  if (Array.from(text).length > MAX_TEXT)
    return invalid("text", `text exceeds ${MAX_TEXT} characters`);
  return undefined;
}

function parseWidgets(raw: unknown): Result<readonly Reference[], DomainError<"invalid-message">> {
  if (raw === undefined) return ok([]);
  if (!Array.isArray(raw)) return invalid("widgets", "widgets must be a list");
  if (raw.length > MAX_WIDGETS) return invalid("widgets", `at most ${MAX_WIDGETS} widgets`);
  const widgets: Reference[] = [];
  for (const [i, item] of raw.entries()) {
    const parsed = typeof item === "string" ? parseReference(item) : undefined;
    if (parsed === undefined || !parsed.ok) {
      return invalid(`widgets.${i}`, `widgets.${i} must be a reference`);
    }
    widgets.push(parsed.value);
  }
  return ok(widgets);
}

function validate(
  input: PostInput,
  widgets: readonly Reference[],
): Result<ValidPost, DomainError<"invalid-message">> {
  const bad = checkText(input.text);
  if (bad !== undefined) return bad;
  if (input.replyTo !== undefined && !REPLY_TO.test(input.replyTo)) {
    return invalid("replyTo", "replyTo must be a message id");
  }
  const text = String(input.text);
  return ok({
    text,
    references: extractChips(text).map((chip) => chip.reference),
    widgets,
    ...(input.thread === undefined ? {} : { thread: input.thread }),
    ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }),
  });
}

/** A user message carries no widgets. */
export function validateUserPost(
  input: PostInput,
): Result<ValidPost, DomainError<"invalid-message">> {
  if (
    input.widgets !== undefined &&
    !(Array.isArray(input.widgets) && input.widgets.length === 0)
  ) {
    return invalid("widgets", "a user message has no widgets");
  }
  return validate(input, []);
}

export function validateOrchestratorPost(
  input: PostInput,
): Result<ValidPost, DomainError<"invalid-message">> {
  const widgets = parseWidgets(input.widgets);
  return widgets.ok ? validate(input, widgets.value) : widgets;
}
