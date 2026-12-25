import { routingOfChoice, withRouting, type RedirectChoice } from "./redirect.ts";
import type { ChatEntryView, ChatPageView, RelatedView } from "./views.ts";

const own = <T>(items: Readonly<Record<string, T>> | undefined, id: string): T | undefined =>
  items !== undefined && Object.hasOwn(items, id) ? items[id] : undefined;

/** The text of a question's button; a change or Shaping the related read lacks is named by its id. */
export function choiceLabel(choice: RedirectChoice, related: RelatedView | undefined): string {
  if (choice.decision === "reply") return "Just answer";
  if (choice.decision === "attach") {
    return `Add to ${own(related?.changes, choice.changeId)?.name ?? choice.changeId}`;
  }
  return "shapingId" in choice
    ? `Add to ${own(related?.shapings, choice.shapingId)?.title ?? choice.shapingId}`
    : `Open a Shaping: ${choice.title}`;
}

const picked = (entry: ChatEntryView, index: number): ChatEntryView =>
  entry.question === undefined
    ? entry
    : { ...entry, question: { ...entry.question, open: false, chosen: index } };

/**
 * The page with the question `questionId` shown as settled with its choice at `index`, and the
 * message it asks about, when the page holds it, as redirected there; the same page when it does
 * not hold that question and choice.
 */
export function withPick(
  page: ChatPageView,
  questionId: string,
  index: number,
  at: string,
): ChatPageView {
  const question = page.entries.find((e) => e.message.id === questionId)?.question;
  const choice = question?.choices[index];
  if (question === undefined || choice === undefined) return page;
  const marked = {
    ...page,
    entries: page.entries.map((e) => (e.message.id === questionId ? picked(e, index) : e)),
  };
  return withRouting(marked, question.messageId, routingOfChoice(choice, at));
}
