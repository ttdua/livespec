import { openChangeHits, openShapings, type RedirectChoice } from "../domain/redirect.ts";
import type { RedirectOptionId } from "../domain/redirect-options.ts";
import type { RelatedView } from "../domain/views.ts";
import { searchRefs } from "../remote/chat.remote.ts";

export interface RedirectMenu {
  /** The option being filled in, if any. */
  readonly step: RedirectOptionId | undefined;
  /** What the user typed for the step: a change search or a Shaping title. */
  text: string;
  readonly title: string;
  readonly changes: ReturnType<typeof openChangeHits>;
  readonly shapings: ReturnType<typeof openShapings>;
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
  readonly shapings: ReturnType<typeof openShapings>;

  constructor(
    projectId: () => string,
    related: () => RelatedView | undefined,
    onRedirect: (choice: RedirectChoice) => void,
  ) {
    this.#onRedirect = onRedirect;
    this.#search = $derived(
      this.step === "change"
        ? searchRefs({ projectId: projectId(), text: `chg:${this.text}` })
        : undefined,
    );
    this.changes = $derived(openChangeHits(this.#search?.current ?? [], related()));
    this.shapings = $derived(this.step === "add-shaping" ? openShapings(related()) : []);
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
