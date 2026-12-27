import type { RedirectChoice } from "./redirect.ts";

export type RoutingDecisionView = "reply" | "command" | "attach" | "shape";

/** One routing of a message; `changeId` only for `attach`. */
export type RoutingView = {
  readonly decision: RoutingDecisionView;
  readonly changeId?: string;
  readonly at: string;
};

export type ChatMessageView = {
  readonly id: string;
  readonly author: "user" | "orchestrator";
  readonly text: string;
  readonly at: string;
  /** Widget references in their text form. */
  readonly widgets: readonly string[];
  readonly thread?: { readonly kind: "change" | "shaping"; readonly id: string };
  readonly replyTo?: string;
};

export type ChatEntryView = {
  readonly message: ChatMessageView;
  /** `current` is the routing in force; `history` the earlier ones, oldest first. */
  readonly routing?: { readonly current: RoutingView; readonly history: readonly RoutingView[] };
  /** On a user message whose question is open. */
  readonly waiting?: true;
  /** On a question of the orchestrator. */
  readonly question?: {
    readonly messageId: string;
    readonly choices: readonly RedirectChoice[];
    readonly open: boolean;
    /** Index of the choice it was settled with; absent while open or when settled with none. */
    readonly chosen?: number;
  };
};

/**
 * Newest first, as `listMessages`. `next` is the position at the old end of the page, `previous` the
 * one at its new end; each is absent when the chat has nothing beyond that end.
 */
export type ChatPageView = {
  readonly entries: readonly ChatEntryView[];
  readonly next?: string;
  readonly previous?: string;
};

/**
 * Where a page is read from: the messages `older` (the default) or `newer` than `cursor`. Without a
 * `cursor`, `older` reads the newest messages and `newer` the oldest ones.
 */
export type PagePosition = {
  readonly cursor?: string;
  readonly direction?: "older" | "newer";
};

export type ChangeRelated = {
  readonly name: string;
  readonly state: string;
  readonly statusLine: string;
  readonly waiting: number;
  readonly closed: boolean;
};

export type RelatedView = {
  readonly waiting: readonly {
    readonly id: string;
    readonly ask: string;
    readonly whyNow: string;
    readonly kind: string;
  }[];
  readonly running: readonly {
    readonly kind: "change" | "shaping";
    readonly id: string;
    readonly title: string;
    readonly status: string;
  }[];
  readonly changes: Readonly<Record<string, ChangeRelated>>;
  readonly shapings: Readonly<
    Record<string, { readonly title: string; readonly status: string; readonly open: boolean }>
  >;
};

/** Per-project counters; a live stream yields these and never content. */
export type ChatVersions = {
  readonly latest: number;
  readonly routing: number;
  readonly items: number;
  readonly forge: number;
};
