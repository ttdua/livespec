import { MAX_TEXT } from "@livespec/orchestrator";
import * as v from "valibot";
import { projectIdSchema } from "#lib/features/shell/domain.ts";
import { composerError, storedLength, type ComposerDraft } from "../domain/composer.ts";

export const MAX_SEARCH_TEXT = 200;
/** The longest text of a redirect search box: with its kind prefix it still fits the search. */
export const MAX_REDIRECT_SEARCH = MAX_SEARCH_TEXT - "chg:".length;
export const MAX_TITLE = 120;
export const MAX_KEY = 200;

const idSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(64));

export const messagesArgSchema = v.object({
  projectId: projectIdSchema,
  cursor: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(200))),
  direction: v.optional(v.picklist(["older", "newer"])),
});

export const searchArgSchema = v.object({
  projectId: projectIdSchema,
  text: v.pipe(v.string(), v.maxLength(MAX_SEARCH_TEXT)),
});

/** The text of a message: not blank, and at most `MAX_TEXT` code points of the stored text. */
const messageText = v.pipe(
  v.string(),
  v.check((text) => composerError(text) !== "empty", "The message is empty"),
  v.check((text) => storedLength(text) <= MAX_TEXT, "The message is too long"),
);

/** `thread` of the send form: `change:<id>` or `shaping:<id>`. */
const threadFieldSchema = v.pipe(v.string(), v.regex(/^(change|shaping):[^\s:]+$/));

export const sendSchema = v.object({
  projectId: projectIdSchema,
  text: messageText,
  key: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_KEY)),
  thread: v.optional(threadFieldSchema),
  replyTo: v.optional(idSchema),
});

const titleSchema = v.pipe(
  v.string(),
  v.transform((t) => t.trim()),
  v.minLength(1),
  v.maxLength(MAX_TITLE),
);

export const redirectTargetSchema = v.union([
  v.object({ decision: v.literal("reply") }),
  v.object({ decision: v.literal("attach"), changeId: idSchema }),
  v.object({ decision: v.literal("shape"), shapingId: idSchema }),
  v.object({ decision: v.literal("shape"), title: titleSchema }),
]);

export const redirectSchema = v.object({
  projectId: projectIdSchema,
  messageId: idSchema,
  target: redirectTargetSchema,
});

export const answerQuestionSchema = v.object({
  projectId: projectIdSchema,
  questionId: idSchema,
  choice: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(3)),
});

export type SendInput = v.InferOutput<typeof sendSchema>;
export type RedirectInput = v.InferOutput<typeof redirectSchema>;

/** The composer draft as stored; a value that fails it reads as no draft. */
export const composerDraftSchema: v.GenericSchema<unknown, ComposerDraft> = v.object({
  text: v.string(),
  key: v.string(),
  prefill: v.exactOptional(v.string()),
});
