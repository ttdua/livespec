import type { RequestDialogView } from "#lib/features/requests/domain.ts";
import {
  useReviewContent,
  type ContentAdditions,
  type RequestViewProps,
  type ReviewContent,
} from "#lib/features/requests/index.ts";
import { reportOf } from "../domain/classification-edits.ts";
import type { PlanGateView } from "../domain/types.ts";
import { unitLevels, type OrderedUnit } from "../domain/unit-order.ts";
import { getPlanGate } from "../remote/plan-gate.remote.ts";
import {
  useClassificationEdits,
  type ClassificationEdits,
} from "./use-classification-edits.svelte.ts";

export interface PlanGate extends ReviewContent<PlanGateView> {
  readonly levels: readonly (readonly OrderedUnit[])[];
  readonly edits: ClassificationEdits;
}

type PlanGateInput = Readonly<{
  /** The request as the frame shows it. */
  request: () => RequestDialogView;
  draft: () => RequestViewProps["draft"];
  sending: () => boolean;
  shown: () => RequestViewProps["shown"];
}>;

class PlanGateState implements PlanGate {
  readonly #draft: () => RequestViewProps["draft"];
  readonly #review: ReviewContent<PlanGateView>;
  readonly edits: ClassificationEdits;

  constructor({ request, draft, sending, shown }: PlanGateInput) {
    this.#draft = draft;
    this.#review = useReviewContent({
      request,
      shown,
      query: getPlanGate,
      additions: (content) => this.#additions(content),
    });
    this.edits = useClassificationEdits({
      units: () => this.content?.units ?? [],
      draft,
      locked: sending,
    });
  }

  get content(): PlanGateView | undefined {
    return this.#review.content;
  }

  get failed(): boolean {
    return this.#review.failed;
  }

  get levels(): PlanGate["levels"] {
    return unitLevels(this.content?.units ?? []);
  }

  #additions({ closed, units, blocked }: PlanGateView): ContentAdditions {
    return closed ? {} : reportOf(units, this.#draft().value.edits, blocked);
  }
}

/** The content of a Plan gate with the user's edits, followed as the content of a review. */
export function usePlanGate(input: PlanGateInput): PlanGate {
  return new PlanGateState(input);
}
