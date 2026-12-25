import { tick, untrack } from "svelte";
import { activeWatches, dialogMutations } from "#lib/features/dialogs/index.ts";
import {
  isAnswerBlocked,
  REFUSAL_COPY,
  submitWithStack,
  type AnswerField,
  type RequestDialogView,
} from "../domain.ts";
import { answerRequest } from "../remote/requests.remote.ts";
import { answerPreflightSchema } from "../schemas/answer.schema.ts";
import type { AnswerDraftHook } from "./use-answer-draft.svelte.ts";
import type { SubmitLock } from "./use-submit-lock.svelte.ts";

export type AnswerFormHandle = ReturnType<typeof answerRequest.for>;

export interface AnswerForm {
  /**
   * The form to spread on the `<form>`. Its fields `id`, `choice`, `ownAnswer`, `notes`,
   * `contentVersion` and `comments` are hidden inputs filled from the view and the draft.
   */
  readonly form: AnswerFormHandle;
  /** The answer is on its way; what is typed now would be lost when it is accepted. */
  readonly sending: boolean;
  /** The content is stale or the view behind the item; Reload is what helps. */
  readonly outdated: boolean;
  /** Submitting does nothing now: outdated, or a submit on its way. */
  readonly blocked: boolean;
  /** Why the answer as a whole was refused or not sent; gone once other content is shown. */
  readonly error: string | undefined;
  /** Why `path` was refused; gone once other content is shown. */
  issues(path: AnswerField): readonly string[];
}

type AnswerFormInput = Readonly<{
  view: () => RequestDialogView;
  draft: AnswerDraftHook;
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
      untrack(() => this.#recheck());
    });
  }

  get sending(): boolean {
    return this.#input.lock.sending === "answer";
  }

  get outdated(): boolean {
    return isAnswerBlocked({
      stale: this.#input.stale(),
      viewVersion: this.#input.view().version,
      itemVersion: this.#input.itemVersion(),
      sending: false,
    });
  }

  get blocked(): boolean {
    return this.outdated || this.#input.lock.sending !== undefined;
  }

  get error(): string | undefined {
    if (this.#failedAt === this.#input.view().version) return REFUSAL_COPY.notSent;
    return this.form.fields.issues()?.[0]?.message;
  }

  issues = (path: AnswerField): readonly string[] =>
    this.form.fields[path].issues()?.map(({ message }) => message) ?? [];

  /**
   * Runs the preflight again while issues show, so one goes once its field is corrected; the
   * server's refusals stay.
   */
  #recheck(): void {
    if ((this.form.fields.allIssues()?.length ?? 0) === 0) return;
    void this.form.validate({ preflightOnly: true, all: true });
  }

  readonly #submit = async (form: Submitted): Promise<void> => {
    if (this.blocked) return;
    const { version } = this.#input.view();
    this.#failedAt = undefined;
    const outcome = await this.#input.lock.hold("answer", () =>
      submitWithStack(form, { mutations: dialogMutations, watches: activeWatches }),
    );
    if (outcome === "failed") this.#failedAt = version;
    if (outcome === "refused") {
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
