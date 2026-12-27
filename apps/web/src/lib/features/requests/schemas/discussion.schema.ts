import * as v from "valibot";
import { REFUSAL_COPY } from "../domain/refusal.ts";
import { requestIdSchema } from "./answer.schema.ts";

const MAX_MESSAGE_CHARACTERS = 20_000;

/** A message of the discussion: not blank, and at most 20000 code points. */
export const discussionFormSchema = v.object({
  id: requestIdSchema,
  text: v.pipe(
    v.string(),
    v.check((text) => text.trim() !== "", REFUSAL_COPY.noMessage),
    v.check((text) => Array.from(text).length <= MAX_MESSAGE_CHARACTERS, REFUSAL_COPY.longMessage),
  ),
});

export type DiscussionFormData = v.InferOutput<typeof discussionFormSchema>;

/** The messages the preflight gives for `data`. */
export const messageFailures = (data: unknown): readonly string[] =>
  v.safeParse(discussionFormSchema, data).issues?.map(({ message }) => message) ?? [];
