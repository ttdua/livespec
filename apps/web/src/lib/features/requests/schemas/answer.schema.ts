import { parseId } from "@livespec/contracts";
import * as v from "valibot";
import { parseChoice, type Choice } from "../domain/choice.ts";
import { REFUSAL_COPY } from "../domain/refusal.ts";
import type { AnswerDraft, AnswerMode } from "../domain/types.ts";

export const requestIdSchema = v.pipe(
  v.string(),
  v.check((id) => parseId("request", id).ok, "Malformed request id"),
);

const comments = v.array(
  v.object({ target: v.string(), label: v.exactOptional(v.string()), text: v.string() }),
);

export const answerDraftSchema: v.GenericSchema<unknown, AnswerDraft> = v.object({
  choice: v.nullable(v.string()),
  ownAnswer: v.string(),
  notes: v.string(),
  comments,
  edits: v.exactOptional(v.unknown()),
});

export const answerFormSchema = v.object({
  id: requestIdSchema,
  choice: v.optional(v.string(), ""),
  ownAnswer: v.optional(v.string(), ""),
  notes: v.optional(v.string(), ""),
  contentVersion: v.string(),
  comments: v.optional(comments),
  /** The reviewed proposal as JSON text, `""` for none. */
  proposal: v.optional(v.string(), ""),
});

export type AnswerFormData = v.InferOutput<typeof answerFormSchema>;

type FormMode = Extract<AnswerMode, { kind: "form" }>;

const needsNotes = (choice: Choice | undefined, mode: FormMode): boolean =>
  choice?.kind === "option" && mode.options.some((o) => o.id === choice.id && o.requiresNotes);

/** `answerFormSchema` with what the offered choices require, so nothing incomplete is sent. */
export const answerPreflightSchema = (mode: FormMode) =>
  v.pipe(
    answerFormSchema,
    v.forward(
      v.partialCheck(
        [["choice"]],
        ({ choice }) => parseChoice(choice) !== undefined,
        REFUSAL_COPY.noChoice,
      ),
      ["choice"],
    ),
    v.forward(
      v.partialCheck(
        [["choice"], ["ownAnswer"]],
        ({ choice, ownAnswer }) => parseChoice(choice)?.kind !== "own" || ownAnswer.trim() !== "",
        REFUSAL_COPY.noOwnAnswer,
      ),
      ["ownAnswer"],
    ),
    v.forward(
      v.partialCheck(
        [["choice"], ["notes"]],
        ({ choice, notes }) => parseChoice(choice)?.kind !== "changes" || notes.trim() !== "",
        REFUSAL_COPY.noChanges,
      ),
      ["notes"],
    ),
    v.forward(
      v.partialCheck(
        [["choice"], ["notes"]],
        ({ choice, notes }) => !needsNotes(parseChoice(choice), mode) || notes.trim() !== "",
        REFUSAL_COPY.noNotes,
      ),
      ["notes"],
    ),
  );

/** The messages the preflight gives for `data`. */
export const answerFailures = (mode: FormMode, data: unknown): readonly string[] =>
  v.safeParse(answerPreflightSchema(mode), data).issues?.map(({ message }) => message) ?? [];
