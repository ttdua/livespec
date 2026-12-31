import { useLiveRefresh, type Settling } from "#lib/features/dialogs/index.ts";
import type { RequestDialogView } from "../domain/types.ts";
import type { ShownContent } from "../domain/shown-content.ts";
import type { RequestViewProps } from "../request-views.ts";

/** What a view adds to the report of its shown content. */
export type ContentAdditions = Pick<
  Extract<ShownContent, { state: "shown" }>,
  "approval" | "changesComments"
>;

type Versioned = Readonly<{
  /** The version of the request the content was read with. */
  version: string;
  contentVersion: string;
}>;

export interface ReviewContent<Content> {
  /** `undefined` until loaded; a failed refresh keeps the shown one. */
  readonly content: Content | undefined;
  /** The content of the shown request could not be read. */
  readonly failed: boolean;
}

type ReviewContentInput<Content> = Readonly<{
  /** The request as the frame shows it. */
  request: () => RequestDialogView;
  shown: () => RequestViewProps["shown"];
  /** The query of the content of the request `id`. */
  query: (id: string) => Settling & { readonly current: Content | undefined };
  /** Read after the caller is set up, only for content at the version of the shown request. */
  additions?: (content: Content) => ContentAdditions;
}>;

class ReviewContentState<Content extends Versioned> implements ReviewContent<Content> {
  readonly #request: () => RequestDialogView;
  readonly #additions: ReviewContentInput<Content>["additions"];
  readonly #query: ReturnType<ReviewContentInput<Content>["query"]>;

  constructor({ request, shown, query, additions }: ReviewContentInput<Content>) {
    this.#request = request;
    this.#additions = additions;
    const id = $derived(request().id);
    this.#query = $derived(query(id));
    useLiveRefresh({
      subject: () => id,
      query: () => query(id),
      latest: () => request().version,
      shown: () => this.content?.version,
    });
    const report = $derived(this.#report());
    $effect(() => shown().report(report));
  }

  get content(): Content | undefined {
    return this.#query.current;
  }

  get failed(): boolean {
    return this.#query.error !== undefined && this.#latest() === undefined;
  }

  /** The content while it is at the version of the shown request. */
  #latest(): Content | undefined {
    const content = this.content;
    return content?.version === this.#request().version ? content : undefined;
  }

  #report(): ShownContent {
    if (this.failed) return { state: "failed" };
    const content = this.#latest();
    if (content === undefined) return { state: "loading" };
    return {
      state: "shown",
      contentVersion: content.contentVersion,
      ...this.#additions?.(content),
    };
  }
}

/**
 * The content of a review, read again when the version of the shown request moves, and reported to
 * the frame.
 */
export function useReviewContent<Content extends Versioned>(
  input: ReviewContentInput<Content>,
): ReviewContent<Content> {
  return new ReviewContentState(input);
}
