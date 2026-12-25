import type { RequestKind } from "@livespec/contracts";
import type { Component } from "svelte";
import type { RequestDialogView } from "./domain.ts";
import type { AnswerDraftHook } from "./requests.types.ts";

/** What the main view of a request kind is given. */
export type RequestViewProps = {
  view: RequestDialogView;
  /** The answer being written, with its comments. */
  draft: AnswerDraftHook;
  /** "Content changed" is shown. */
  stale: boolean;
};

/** What a request kind adds to the common frame; a kind that needs no view omits `Main`. */
export interface RequestKindView {
  readonly kind: RequestKind;
  readonly Main?: Component<RequestViewProps>;
}

// Static registration code, not user data: filled once at startup.
const views = new Map<RequestKind, RequestKindView>();

/** Registers each entry; throws on a second, different entry for a kind. */
export function registerRequestViews(list: readonly RequestKindView[]): void {
  for (const view of list) {
    const existing = views.get(view.kind);
    // The same object again is HMR re-evaluating the registration point.
    if (existing === view) continue;
    if (existing !== undefined) throw new Error(`request view already registered: ${view.kind}`);
    views.set(view.kind, view);
  }
}

/** `undefined` for a kind whose own view is not available. */
export function requestView(kind: RequestKind): RequestKindView | undefined {
  return views.get(kind);
}
