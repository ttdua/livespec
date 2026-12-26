import {
  openChangeHits,
  redirectSearchText,
  shapingChoices,
  type OpenShaping,
  type RedirectChoice,
  type RedirectHit,
  type RedirectSearchState,
} from "../domain/redirect.ts";
import type { RedirectOptionId } from "../domain/redirect-options.ts";
import type { RelatedView } from "../domain/views.ts";
import { searchRefs } from "../remote/chat.remote.ts";

export interface RedirectMenu {
  /** The option being filled in, if any. */
  readonly step: RedirectOptionId | undefined;
  /** What the user typed for the step: a search or a Shaping title. */
  text: string;
  readonly title: string;
  readonly changes: ReturnType<typeof openChangeHits>;
  readonly shapings: readonly OpenShaping[];
  /** The search of the open step; `settled` when nothing is searched. */
  readonly searchState: RedirectSearchState;
  /** Picks an option; `answer` redirects at once, the others open their step. */
  readonly choose: (id: RedirectOptionId) => void;
  /** Closes the step and redirects. */
  readonly done: (choice: RedirectChoice) => void;
}

class RedirectMenuState implements RedirectMenu {
  readonly #onRedirect: (choice: RedirectChoice) => void;
  step = $state<RedirectOptionId | undefined>();
  text = $state("");
  readonly title = $derived(this.text.trim());
  /** Holds the query while it is shown: a proxy nobody holds is collected and its cache entry evicted. */
  readonly #search: ReturnType<typeof searchRefs> | undefined;
  readonly changes: ReturnType<typeof openChangeHits>;
  readonly shapings: readonly OpenShaping[];
  readonly searchState: RedirectSearchState;

  constructor(
    projectId: () => string,
    related: () => RelatedView | undefined,
    onRedirect: (choice: RedirectChoice) => void,
  ) {
    this.#onRedirect = onRedirect;
    this.#search = $derived.by(() => {
      const text = redirectSearchText(this.step, this.text);
      return text === undefined ? undefined : searchRefs({ projectId: projectId(), text });
    });
    const hits: readonly RedirectHit[] = $derived(this.#search?.current ?? []);
    this.changes = $derived(this.step === "change" ? openChangeHits(hits, related()) : []);
    this.shapings = $derived(
      this.step === "add-shaping" ? shapingChoices(this.text, hits, related()) : [],
    );
    this.searchState = $derived.by(() => {
      if (this.#search?.error !== undefined) return "failed";
      return this.#search !== undefined && !this.#search.ready ? "running" : "settled";
    });
  }

  choose = (id: RedirectOptionId): void => {
    if (id === "answer") return this.done({ decision: "reply" });
    this.step = id;
    this.text = "";
  };

  done = (choice: RedirectChoice): void => {
    this.step = undefined;
    this.text = "";
    this.#onRedirect(choice);
  };
}

export function useRedirectMenu(
  projectId: () => string,
  related: () => RelatedView | undefined,
  onRedirect: (choice: RedirectChoice) => void,
): RedirectMenu {
  return new RedirectMenuState(projectId, related, onRedirect);
}
