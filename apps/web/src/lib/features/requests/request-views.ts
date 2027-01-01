import type { RequestKind } from "@livespec/contracts";
import type { Component } from "svelte";
import type { RequestDialogView, ShownContent } from "./domain.ts";
import type { AnswerDraftHook } from "./requests.types.ts";

/**
 * What the main view of a request kind is given. `Main` stays mounted when the request is closed or
 * awaits a revision, so it looks at `view.answer.kind`. It is shown outside the answer form: an
 * editor in it needs its own `<form>`, or the submit shortcut sends the answer while it has focus.
 */
export type RequestViewProps = {
  view: RequestDialogView;
  /** The answer being written, with its comments. */
  draft: AnswerDraftHook;
  /** "Content changed" is shown. */
  stale: boolean;
  /** An answer is on its way; comments and edits must not change. */
  sending: boolean;
  shown: {
    /** Call it whenever what the view shows or adds to an answer changes. */
    report(content: ShownContent): void;
    /** Rises with each refused answer: what was read besides the content may be old. */
    readonly refusals: number;
  };
};

/** What a request kind adds to the common frame; a kind that needs no view omits `Main`. */
export interface RequestKindView {
  readonly kind: RequestKind;
  readonly Main?: Component<RequestViewProps>;
  /** The view shows the briefing itself, so the frame leaves out its own area. */
  readonly showsBriefing?: true;
}

const views = new Map<RequestKind, RequestKindView>();

/**
 * Registers each entry; throws on a second, different entry for a kind. The same object again is
 * accepted, so a registration point that runs twice (HMR) registers constants. Call it at startup.
 */
export function registerRequestViews(list: readonly RequestKindView[]): void {
  for (const view of list) {
    const existing = views.get(view.kind);
    if (existing === view) continue;
    if (existing !== undefined) throw new Error(`request view already registered: ${view.kind}`);
    views.set(view.kind, view);
  }
}

/** `undefined` for a kind whose own view is not available. */
export function requestView(kind: RequestKind): RequestKindView | undefined {
  return views.get(kind);
}

/** The frame shows the area with the agent's briefing. */
export const briefingShown = (view: RequestKindView | undefined, claims: number): boolean =>
  view?.showsBriefing !== true && claims > 0;
