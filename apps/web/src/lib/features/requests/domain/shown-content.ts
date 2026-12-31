import { parseChoice } from "./choice.ts";
import { withoutBlankComments } from "./comments.ts";
import type { AnswerDraft } from "./types.ts";

/** What a main view reports about the content it shows. */
export type ShownContent =
  | Readonly<{ state: "loading" }>
  | Readonly<{ state: "failed" }>
  | Readonly<{
      state: "shown";
      contentVersion: string;
      /** What an approval takes from the view; `blocked` is why it cannot be approved now. */
      approval?: Readonly<{ proposal?: string; blocked?: string; hint?: string }>;
      /** Added after the user's comments on Request changes. */
      changesComments?: AnswerDraft["comments"];
    }>;

/** What a dialog says while the content of a main view is not shown. */
export const CONTENT_COPY = {
  loading: "Loading the content…",
  failed: "The content could not be read.",
} as const;

const isApproval = (choice: string | null): boolean => parseChoice(choice ?? "")?.kind === "option";

const approvalOf = (content: ShownContent | undefined, choice: string | null) =>
  content?.state === "shown" && isApproval(choice) ? content.approval : undefined;

/**
 * Why the answer cannot be sent now. A kind with a main view waits until that view shows
 * `contentVersion`; without one nothing blocks.
 */
export function submitBlock(
  content: ShownContent | undefined,
  answer: Readonly<{ hasMain: boolean; contentVersion: string; choice: string | null }>,
): string | undefined {
  if (!answer.hasMain) return undefined;
  if (content?.state === "failed") return CONTENT_COPY.failed;
  if (content?.state !== "shown" || content.contentVersion !== answer.contentVersion) {
    return CONTENT_COPY.loading;
  }
  return approvalOf(content, answer.choice)?.blocked;
}

/** What the view says about an approval with `choice`. */
export const approvalHint = (
  content: ShownContent | undefined,
  choice: string | null,
): string | undefined => approvalOf(content, choice)?.hint;

/** The reviewed proposal, `""` for none, and the comments an answer with `choice` carries. */
export function answerAdditions(
  content: ShownContent | undefined,
  choice: string | null,
  comments: AnswerDraft["comments"],
): Readonly<{ proposal: string; comments: AnswerDraft["comments"] }> {
  const added =
    content?.state === "shown" && choice === "changes" ? (content.changesComments ?? []) : [];
  return {
    proposal: approvalOf(content, choice)?.proposal ?? "",
    comments: withoutBlankComments([...comments, ...added]),
  };
}
