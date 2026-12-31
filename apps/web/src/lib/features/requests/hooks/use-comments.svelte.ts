import { tick } from "svelte";
import type { Attachment } from "svelte/attachments";
import { SvelteSet } from "svelte/reactivity";
import { withComment, withoutBlankComments, type CommentView } from "../domain.ts";
import type { AnswerDraftHook } from "../requests.types.ts";

export interface Comments {
  /** The comment on `target`, `""` without one. */
  text(target: string): string;
  /** A box for `target` is shown: it has a comment, or the user opened it. */
  isOpen(target: string): boolean;
  /** Shows the box of `target`; `focused` on its editor then takes the focus. */
  open(target: string): void;
  focused(target: string): Attachment<HTMLElement>;
  /** Stores `comment` in the draft, unless locked. */
  write(comment: CommentView): void;
  /** Call it when the editor of `target` loses the focus: a blank comment and its box go, unless locked. */
  left(target: string): void;
}

type CommentsInput = Readonly<{
  draft: () => AnswerDraftHook;
  /** An answer is on its way. */
  locked: () => boolean;
}>;

class CommentsState implements Comments {
  readonly #input: CommentsInput;
  readonly #opened = new SvelteSet<string>();
  /** The box the user just opened; not reactive, so it takes the focus once. */
  #focus: string | undefined;

  constructor(input: CommentsInput) {
    this.#input = input;
  }

  text = (target: string): string =>
    this.#input.draft().value.comments.find((c) => c.target === target)?.text ?? "";

  isOpen = (target: string): boolean => this.#opened.has(target) || this.text(target) !== "";

  open = (target: string): void => {
    this.#focus = target;
    this.#opened.add(target);
  };

  focused =
    (target: string): Attachment<HTMLElement> =>
    (element) => {
      if (this.#focus !== target) return;
      this.#focus = undefined;
      void tick().then(() => element.focus());
    };

  write = (comment: CommentView): void => {
    if (this.#input.locked()) return;
    this.#opened.add(comment.target);
    const draft = this.#input.draft();
    draft.setComments(withComment(draft.value.comments, comment));
  };

  left = (target: string): void => {
    if (this.#input.locked()) return;
    if (this.text(target).trim() === "") this.#opened.delete(target);
    const draft = this.#input.draft();
    const kept = withoutBlankComments(draft.value.comments, target);
    if (kept.length < draft.value.comments.length) draft.setComments(kept);
  };
}

/** The comment boxes over the comments of a draft. */
export function useComments(input: CommentsInput): Comments {
  return new CommentsState(input);
}
