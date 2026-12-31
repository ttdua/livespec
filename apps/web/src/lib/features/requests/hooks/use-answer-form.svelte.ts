import { tick, untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { activeWatches, dialogMutations } from "#lib/features/dialogs/index.ts";
import {
  answerAdditions,
  approvalHint,
  isAnswerOutdated,
  REFUSAL_COPY,
  submitBlock,
  submitWithStack,
  type AnswerDraft,
  type AnswerField,
  type RequestDialogView,
} from "../domain.ts";
import { answerRequest } from "../remote/requests.remote.ts";
import { answerFailures, answerPreflightSchema } from "../schemas/answer.schema.ts";
import type { AnswerDraftHook } from "../requests.types.ts";
import { usePreflightIssues } from "./use-preflight-issues.svelte.ts";
import type { ShownContentState } from "./use-shown-content.svelte.ts";
import type { SubmitLock } from "./use-submit-lock.svelte.ts";

export type AnswerFormHandle = ReturnType<typeof answerRequest.for>;

export interface AnswerForm {
  /**
   * The form to spread on the `<form>`. Its fields `id`, `choice`, `ownAnswer`, `notes`,
   * `contentVersion`, `comments` and `proposal` are hidden inputs filled from the view, the draft
   * and `additions`.
   */
  readonly form: AnswerFormHandle;
  /** On the `<form>` too: it notes what each submit is missing. */
  readonly submits: Attachment<HTMLFormElement>;
  /** The answer is on its way; what is typed now would be lost when it is accepted. */
  readonly sending: boolean;
  /** The content is stale or the view behind the item; Reload is what helps. */
  readonly outdated: boolean;
  /** What the main view adds to the draft: the `proposal` and `comments` inputs. */
  readonly additions: Readonly<{ proposal: string; comments: AnswerDraft["comments"] }>;
  /** Why the content on screen cannot be answered now. */
  readonly block: string | undefined;
  /** What the main view says about an approval, shown at the submit. */
  readonly hint: string | undefined;
  /** Submitting does nothing now: outdated, `block`, or a submit on its way. */
  readonly blocked: boolean;
  /** Why the answer as a whole was refused or not sent; gone once other content is shown. */
  readonly error: string | undefined;
  /** Why `path` was refused; gone once other content is shown. */
  issues(path: AnswerField): readonly string[];
  /** The refusals that belong to no field: changed content and `error`. */
  readonly formIssues: readonly string[];
}

type AnswerFormInput = Readonly<{
  view: () => RequestDialogView;
  draft: AnswerDraftHook;
  /** What the main view reported. */
  shown: ShownContentState;
  /** The kind registered a main view. */
  hasMain: () => boolean;
  /** Shared with the message box of the dialog. */
  lock: SubmitLock;
  /** "Content changed" is shown. */
  stale: () => boolean;
  /** The version of the shown item. */
  itemVersion: () => string;
  /** Names the dialog (`$props.id()`): one request may be open twice. */
  instance: string;
  /** Called once a refusal by the server is shown. */
  refused: () => void;
}>;

type Submitted = Parameters<Parameters<AnswerFormHandle["enhance"]>[0]>[0];

class AnswerFormState implements AnswerForm {
  readonly #input: AnswerFormInput;
  readonly #preflight = usePreflightIssues();
  readonly #key: string;
  /** One per shown version, so the issues of a refusal go with the content they are about. */
  readonly #instance: AnswerFormHandle;
  readonly form: AnswerFormHandle;
  /** The version whose answer could not be sent. */
  #failedAt = $state<string | undefined>();

  constructor(input: AnswerFormInput) {
    this.#input = input;
    this.#key = $derived(`${input.view().id}@${input.instance}@${input.view().version}`);
    this.#instance = $derived(answerRequest.for(this.#key));
    this.form = $derived.by(() => {
      const { answer } = input.view();
      if (answer.kind === "form") this.#instance.preflight(answerPreflightSchema(answer));
      this.#instance.enhance(this.#submit);
      return this.#instance;
    });
    $effect(() => {
      void input.draft.value;
      untrack(() => this.#preflight.edited(this.#failures()));
    });
  }

  get sending(): boolean {
    return this.#input.lock.sending === "answer";
  }

  get outdated(): boolean {
    return isAnswerOutdated({
      stale: this.#input.stale(),
      viewVersion: this.#input.view().version,
      itemVersion: this.#input.itemVersion(),
    });
  }

  get additions(): AnswerForm["additions"] {
    const { shown, draft } = this.#input;
    return answerAdditions(shown.content, draft.value.choice, draft.value.comments);
  }

  get block(): string | undefined {
    return submitBlock(this.#input.shown.content, {
      hasMain: this.#input.hasMain(),
      contentVersion: this.#input.view().contentVersion,
      choice: this.#input.draft.value.choice,
    });
  }

  get hint(): string | undefined {
    return approvalHint(this.#input.shown.content, this.#input.draft.value.choice);
  }

  get blocked(): boolean {
    return this.outdated || this.block !== undefined || this.#input.lock.sending !== undefined;
  }

  get error(): string | undefined {
    if (this.#failedAt === this.#input.view().version) return REFUSAL_COPY.notSent;
    return this.form.fields.issues()?.[0]?.message;
  }

  get formIssues(): readonly string[] {
    const { error } = this;
    return [...this.issues("contentVersion"), ...(error === undefined ? [] : [error])];
  }

  issues = (path: AnswerField): readonly string[] =>
    this.#preflight.shown(this.form.fields[path].issues()?.map(({ message }) => message) ?? []);

  submits = (form: HTMLFormElement): (() => void) =>
    on(form, "submit", () => {
      this.#failedAt = undefined;
      this.#preflight.submitted(this.#failures());
    });

  /** What the preflight misses in the draft. */
  #failures(): readonly string[] {
    const { id, answer, contentVersion } = this.#input.view();
    if (answer.kind !== "form") return [];
    const { choice, ownAnswer, notes } = this.#input.draft.value;
    return answerFailures(answer, { id, choice: choice ?? "", ownAnswer, notes, contentVersion });
  }

  readonly #submit = async (form: Submitted): Promise<void> => {
    if (this.blocked) return;
    const { version } = this.#input.view();
    const outcome = await this.#input.lock.hold("answer", () =>
      submitWithStack(form, { mutations: dialogMutations, watches: activeWatches }),
    );
    if (outcome === "failed") this.#failedAt = version;
    if (outcome === "refused") {
      this.#input.shown.refused();
      await tick();
      this.#input.refused();
    }
    if (outcome === "accepted") await this.#input.draft.clear().catch(() => undefined);
  };
}

/** The answer form of one open dialog; a refused or failed submit keeps the draft. */
export function useAnswerForm(input: AnswerFormInput): AnswerForm {
  return new AnswerFormState(input);
}
