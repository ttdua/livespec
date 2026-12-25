import type { ChatEntryView, ChatPageView, RelatedView, RoutingView } from "./views.ts";

/** What a redirect asks for, as the remote command carries it. */
export type RedirectChoice =
  | { readonly decision: "reply" }
  | { readonly decision: "attach"; readonly changeId: string }
  | { readonly decision: "shape"; readonly shapingId: string }
  | { readonly decision: "shape"; readonly title: string };

/** The routing the user sees at once, before the server answers. */
export function routingOfChoice(choice: RedirectChoice, at: string): RoutingView {
  return choice.decision === "attach"
    ? { decision: "attach", changeId: choice.changeId, at }
    : { decision: choice.decision, at };
}

const redirected = (entry: ChatEntryView, to: RoutingView): ChatEntryView => {
  if (entry.routing === undefined) return entry;
  const { waiting: _settled, ...rest } = entry;
  return {
    ...rest,
    routing: { current: to, history: [...entry.routing.history, entry.routing.current] },
  };
};

const closed = (entry: ChatEntryView): ChatEntryView =>
  entry.question === undefined ? entry : { ...entry, question: { ...entry.question, open: false } };

/**
 * The page with `messageId` shown as redirected to `to`, no longer waiting, and the open question
 * about it closed; the same page when it holds neither a routed such message nor such a question.
 */
export function withRouting(page: ChatPageView, messageId: string, to: RoutingView): ChatPageView {
  const routed = (e: ChatEntryView) => e.message.id === messageId && e.routing !== undefined;
  const asks = (e: ChatEntryView) => e.question?.messageId === messageId && e.question.open;
  if (!page.entries.some((e) => routed(e) || asks(e))) return page;
  return {
    ...page,
    entries: page.entries.map((e) => {
      if (routed(e)) return redirected(e, to);
      return asks(e) ? closed(e) : e;
    }),
  };
}

/** The reasons shown on the line when a redirect is refused. */
export const REDIRECT_FALLBACK_REASON = "redirect refused";

type ChangeHit = { readonly kind: string; readonly id: string; readonly title: string };

/** The changes of a `chg:` search that are not closed, per the related read. */
export function openChangeHits<T extends ChangeHit>(
  hits: readonly T[],
  related: RelatedView | undefined,
): readonly T[] {
  return hits.filter((hit) => {
    if (hit.kind !== "change" || related === undefined) return false;
    const change = Object.hasOwn(related.changes, hit.id) ? related.changes[hit.id] : undefined;
    return change !== undefined && !change.closed;
  });
}

/** The open Shapings of the related read, in their order. */
export function openShapings(
  related: RelatedView | undefined,
): readonly { readonly id: string; readonly title: string; readonly status: string }[] {
  return Object.entries(related?.shapings ?? {})
    .filter(([, s]) => s.open)
    .map(([id, s]) => ({ id, title: s.title, status: s.status }));
}

/** The reason shown on the routing line for a refusal, e.g. `change-closed` → `change closed`. */
export const redirectReason = (code: string): string => code.replaceAll("-", " ");
