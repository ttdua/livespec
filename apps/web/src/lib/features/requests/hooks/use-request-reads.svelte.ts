import { firstReadsSettled } from "#lib/features/dialogs/domain.ts";
import { getDraft } from "#lib/features/dialogs/index.ts";
import { answerDraftKey, type DiscussionView, type RequestDialogView } from "../domain.ts";
import { getDiscussion, getRequest } from "../remote/requests.remote.ts";

export interface RequestReads {
  /** `undefined` until loaded; a failed refresh keeps the shown one. */
  readonly view: RequestDialogView | undefined;
  /** `undefined` until loaded, and after `ready` when it could not be read. */
  readonly discussion: DiscussionView | undefined;
  /**
   * The request, its discussion and the stored draft have each arrived or failed, and stay so while
   * they are read again.
   */
  readonly ready: boolean;
  /** The request could not be loaded and nothing is shown. */
  readonly failed: boolean;
}

class RequestReadsState implements RequestReads {
  readonly #request: ReturnType<typeof getRequest>;
  readonly #discussion: ReturnType<typeof getDiscussion>;
  readonly #draft: ReturnType<typeof getDraft>;

  constructor(id: () => string) {
    this.#request = $derived(getRequest(id()));
    this.#discussion = $derived(getDiscussion(id()));
    this.#draft = $derived(getDraft(answerDraftKey(id())));
  }

  get view(): RequestDialogView | undefined {
    return this.#request.current;
  }

  get discussion(): DiscussionView | undefined {
    return this.#discussion.current;
  }

  get ready(): boolean {
    return firstReadsSettled([this.#request, this.#discussion, this.#draft]);
  }

  get failed(): boolean {
    return !this.#request.ready && this.#request.error !== undefined;
  }
}

/**
 * The reads of a request dialog through the cache its panels share, without following changes: for
 * the related panel, next to a main panel that uses `useRequestPanel`.
 */
export function useRequestReads(id: () => string): RequestReads {
  return new RequestReadsState(id);
}
