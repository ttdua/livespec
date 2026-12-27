import { itemVersion, panelVersion, type ItemView } from "#lib/features/dialogs/domain.ts";
import { useLiveRefresh } from "#lib/features/dialogs/index.ts";
import { useNow, type Now } from "#lib/shared/hooks/use-now.svelte.ts";
import type { DiscussionView, RequestDialogView } from "../domain.ts";
import { getDiscussion, getRequest } from "../remote/requests.remote.ts";
import { useRequestReads, type RequestReads } from "./use-request-reads.svelte.ts";

export interface RequestPanel extends RequestReads, Now {}

type RequestPanelInput = Readonly<{
  /** The dialog item as shown; its version moves with Reload and the user's own commands. */
  item: () => ItemView;
  /** The live version of the item, with its panel part. */
  latest: () => string | null | undefined;
}>;

class RequestPanelState implements RequestPanel {
  readonly #reads: RequestReads;
  readonly #clock = useNow();

  constructor({ item, latest }: RequestPanelInput) {
    const id = (): string => item().ref.id;
    this.#reads = useRequestReads(id);
    useLiveRefresh({
      subject: id,
      query: () => getRequest(id()),
      latest: () => itemVersion(item().version),
      shown: () => this.view?.version,
    });
    useLiveRefresh({
      subject: id,
      query: () => getDiscussion(id()),
      latest: () => panelVersion(latest()),
      shown: () => this.discussion?.version,
    });
  }

  get view(): RequestDialogView | undefined {
    return this.#reads.view;
  }

  get discussion(): DiscussionView | undefined {
    return this.#reads.discussion;
  }

  get ready(): boolean {
    return this.#reads.ready;
  }

  get failed(): boolean {
    return this.#reads.failed;
  }

  get now(): number {
    return this.#clock.now;
  }
}

/**
 * The reads of a request dialog, kept current: the request follows the shown item, so new content
 * waits for Reload, and the discussion follows the live version. One per dialog.
 */
export function useRequestPanel(input: RequestPanelInput): RequestPanel {
  return new RequestPanelState(input);
}
