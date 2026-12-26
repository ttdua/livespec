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
 * The page after the pick of the choice at `index` of the question `asking`: that question shown as
 * settled with it and the message it asks about as redirected there, each where the page holds it;
 * the same page when it holds neither or the question has no such choice.
 */
export function withPick(
  page: ChatPageView,
  asking: ChatEntryView,
  index: number,
  at: string,
): ChatPageView {
  const { question, message } = asking;
  const choice = question?.choices[index];
  if (question === undefined || choice === undefined) return page;
  const isAsking = (e: ChatEntryView) => e.message.id === message.id;
  const marked = page.entries.some(isAsking)
    ? { ...page, entries: page.entries.map((e) => (isAsking(e) ? picked(e, index) : e)) }
    : page;
  return withRouting(marked, question.messageId, routingOfChoice(choice, at));
}

/** The message `messageId`, then the questions about it among `entries`, by message id. */
export function aboutMessage(
  entries: readonly ChatEntryView[],
  messageId: string,
): readonly string[] {
  const asking = entries.filter((e) => e.question?.messageId === messageId);
  return [messageId, ...asking.map((e) => e.message.id)];
}

/** `refusals`, keyed by message id, without those of `messageIds`. */
export function withoutRefusals(
  refusals: Readonly<Record<string, string>>,
  messageIds: readonly string[],
): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(refusals).filter(([id]) => !messageIds.includes(id)));
}
