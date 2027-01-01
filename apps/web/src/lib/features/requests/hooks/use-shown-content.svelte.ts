import type { ShownContent } from "../domain.ts";
import type { RequestViewProps } from "../request-views.ts";

export interface ShownContentState {
  /** `undefined` before the main view reported anything. */
  readonly content: ShownContent | undefined;
  readonly refusals: number;
  readonly report: RequestViewProps["shown"]["report"];
  /** Call it once an answer was refused. */
  refused(): void;
}

class ShownContentHolder implements ShownContentState {
  #content = $state.raw<ShownContent | undefined>();
  #refusals = $state(0);

  get content(): ShownContent | undefined {
    return this.#content;
  }

  get refusals(): number {
    return this.#refusals;
  }

  report = (content: ShownContent): void => {
    this.#content = content;
  };

  refused = (): void => {
    this.#refusals += 1;
  };
}

/** What the main view of one dialog reported, and the refusals it is told about. */
export function useShownContent(): ShownContentState {
  return new ShownContentHolder();
}
