import type { RequestDialogView } from "#lib/features/requests/domain.ts";
import {
  useReviewContent,
  type RequestViewProps,
  type ReviewContent,
} from "#lib/features/requests/index.ts";
import { commentTargets, type DefineGateView } from "../domain.ts";
import { getDefineGate } from "../remote/define-gate.remote.ts";

export interface DefineGate extends ReviewContent<DefineGateView> {
  /** The targets of the shown items; `undefined` until loaded. */
  readonly targets: ReadonlySet<string> | undefined;
}

type DefineGateInput = Readonly<{
  /** The request as the frame shows it. */
  request: () => RequestDialogView;
  shown: () => RequestViewProps["shown"];
}>;

class DefineGateState implements DefineGate {
  readonly #review: ReviewContent<DefineGateView>;

  constructor({ request, shown }: DefineGateInput) {
    this.#review = useReviewContent({ request, shown, query: getDefineGate });
  }

  get content(): DefineGateView | undefined {
    return this.#review.content;
  }

  get failed(): boolean {
    return this.#review.failed;
  }

  get targets(): ReadonlySet<string> | undefined {
    const delta = this.content?.delta;
    if (delta === undefined) return undefined;
    return delta.kind === "shown" ? commentTargets(delta) : new Set();
  }
}

/** The content of a Define gate, followed as the content of a review. */
export function useDefineGate(input: DefineGateInput): DefineGate {
  return new DefineGateState(input);
}
