import { parseChoice, type RequestDialogView } from "#lib/features/requests/domain.ts";
import {
  useReviewContent,
  type ContentAdditions,
  type RequestViewProps,
  type ReviewContent,
} from "#lib/features/requests/index.ts";
import {
  changeCards,
  changeNameIn,
  proposedNameIn,
  type ChangeCard,
} from "../domain/change-cards.ts";
import { dependencyGraph, type GraphNode } from "../domain/dependency-graph.ts";
import { editIssues, type ChangeIssues } from "../domain/edit-issues.ts";
import { reportOf } from "../domain/proposal-edits.ts";
import type { ReviewContentView, ShapingReviewView } from "../domain/types.ts";
import { getShapingReview } from "../remote/shaping-review.remote.ts";
import { useFinalNames, type FinalNames, type WantedNames } from "./use-final-names.svelte.ts";
import { useProposalEdits, type ProposalEdits } from "./use-proposal-edits.svelte.ts";

type BriefContent = Extract<ReviewContentView, { kind: "brief" }>;

export interface ShapingReview extends ReviewContent<ShapingReviewView> {
  readonly cards: readonly ChangeCard[];
  readonly graph: readonly (readonly GraphNode[])[];
  /** What stops an approval, per index of a proposed change. */
  readonly issues: ReadonlyMap<number, ChangeIssues>;
  /** The targets of the shown changes; `undefined` without a shown brief. */
  readonly targets: ReadonlySet<string> | undefined;
  readonly names: FinalNames;
  readonly edits: ProposalEdits;
  /** An approval is not chosen, so the submit does not say yet that no change gets the notes. */
  readonly noChangeNotice: boolean;
}

type ShapingReviewInput = Readonly<{
  /** The request as the frame shows it. */
  request: () => RequestDialogView;
  draft: () => RequestViewProps["draft"];
  sending: () => boolean;
  shown: () => RequestViewProps["shown"];
}>;

class ShapingReviewState implements ShapingReview {
  readonly #request: () => RequestDialogView;
  readonly #draft: () => RequestViewProps["draft"];
  readonly #review: ReviewContent<ShapingReviewView>;
  readonly edits: ProposalEdits;
  readonly names: FinalNames;
  readonly #issues: ReadonlyMap<number, ChangeIssues>;
  readonly #cards: readonly ChangeCard[];

  constructor({ request, draft, sending, shown }: ShapingReviewInput) {
    this.#request = request;
    this.#draft = draft;
    this.#review = useReviewContent({
      request,
      shown,
      query: getShapingReview,
      additions: () => this.#additions(),
    });
    this.edits = useProposalEdits({
      brief: () => this.#open()?.brief,
      draft,
      locked: sending,
    });
    this.#issues = $derived.by(() => {
      const brief = this.#open()?.brief;
      return brief === undefined ? new Map() : editIssues(brief, this.edits.value);
    });
    this.names = useFinalNames({
      wanted: () => this.#wantedNames(),
      refusals: () => shown().refusals,
    });
    this.#cards = $derived.by(() => {
      const brief = this.#brief();
      return brief === undefined ? [] : changeCards(this.#shownChanges(brief));
    });
  }

  get content(): ShapingReviewView | undefined {
    return this.#review.content;
  }

  get failed(): boolean {
    return this.#review.failed;
  }

  get noChangeNotice(): boolean {
    const choice = parseChoice(this.#draft().value.choice ?? "");
    return this.#open() !== undefined && choice?.kind !== "option";
  }

  get cards(): readonly ChangeCard[] {
    return this.#cards;
  }

  get issues(): ReadonlyMap<number, ChangeIssues> {
    return this.#issues;
  }

  get graph(): ShapingReview["graph"] {
    const brief = this.#brief();
    if (brief === undefined) return [];
    const shown = this.#shownChanges(brief);
    return dependencyGraph(shown.edits, proposedNameIn(shown), changeNameIn(shown.changeNames));
  }

  get targets(): ReadonlySet<string> | undefined {
    return this.#brief() === undefined
      ? undefined
      : new Set(this.#cards.map(({ target }) => target));
  }

  #brief(): BriefContent | undefined {
    const content = this.content?.content;
    return content?.kind === "brief" ? content : undefined;
  }

  /** The shown brief while it can be answered. */
  #open(): BriefContent | undefined {
    const brief = this.#brief();
    return brief?.closed === false ? brief : undefined;
  }

  #shownChanges({ brief, closed, names, changeNames }: BriefContent) {
    return {
      brief,
      closed,
      changeNames,
      edits: closed ? brief.changes : this.edits.value,
      names: closed ? (names.length === 0 ? undefined : names) : this.names.names,
    };
  }

  #wantedNames(): WantedNames | undefined {
    const open = this.#open();
    if (open === undefined || open.brief.changes.length === 0 || this.#issues.size > 0) {
      return undefined;
    }
    const { brief, names } = open;
    return {
      requestId: this.#request().id,
      contentVersion: this.content?.contentVersion ?? "",
      brief,
      edits: this.edits.value,
      seed: names,
    };
  }

  #additions(): ContentAdditions {
    const open = this.#open();
    if (open === undefined) return {};
    return reportOf({
      brief: open.brief,
      edits: this.edits.value,
      names: this.names.names,
      namesFailed: this.names.failed,
      nameOf: changeNameIn(open.changeNames),
    });
  }
}

/**
 * The content of a Shaping review with the user's edits, followed as the content of a review.
 */
export function useShapingReview(input: ShapingReviewInput): ShapingReview {
  return new ShapingReviewState(input);
}
