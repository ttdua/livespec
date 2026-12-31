import { useLiveRefresh } from "#lib/features/dialogs/index.ts";
import {
  parseChoice,
  type RequestDialogView,
  type ShownContent,
} from "#lib/features/requests/domain.ts";
import type { RequestViewProps } from "#lib/features/requests/index.ts";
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

export interface ShapingReview {
  /** `undefined` until loaded; a failed refresh keeps the shown one. */
  readonly content: ShapingReviewView | undefined;
  /** The content of the shown request could not be read. */
  readonly failed: boolean;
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
  readonly #query: ReturnType<typeof getShapingReview>;
  readonly edits: ProposalEdits;
  readonly names: FinalNames;
  readonly #issues: ReadonlyMap<number, ChangeIssues>;
  readonly #cards: readonly ChangeCard[];

  constructor({ request, draft, sending, shown }: ShapingReviewInput) {
    this.#request = request;
    this.#draft = draft;
    const id = $derived(request().id);
    this.#query = $derived(getShapingReview(id));
    useLiveRefresh({
      subject: () => id,
      query: () => getShapingReview(id),
      latest: () => request().version,
      shown: () => this.content?.version,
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
    const report = $derived(this.#report());
    $effect(() => shown().report(report));
  }

  get content(): ShapingReviewView | undefined {
    return this.#query.current;
  }

  get failed(): boolean {
    return this.#query.error !== undefined && this.content?.version !== this.#request().version;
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

  #report(): ShownContent {
    if (this.failed) return { state: "failed" };
    const content = this.content;
    if (content === undefined || content.version !== this.#request().version) {
      return { state: "loading" };
    }
    const shown: ShownContent = { state: "shown", contentVersion: content.contentVersion };
    const open = this.#open();
    if (open === undefined) return shown;
    const additions = reportOf({
      brief: open.brief,
      edits: this.edits.value,
      names: this.names.names,
      namesFailed: this.names.failed,
      nameOf: changeNameIn(open.changeNames),
    });
    return { ...shown, ...additions };
  }
}

/**
 * The content of a Shaping review with the user's edits, read again when the version of the shown
 * request moves, and reported to the frame.
 */
export function useShapingReview(input: ShapingReviewInput): ShapingReview {
  return new ShapingReviewState(input);
}
