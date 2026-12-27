import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { activeWatches, dialogMutations } from "#lib/features/dialogs/index.ts";
import { REFUSAL_COPY, submitWithStack } from "../domain.ts";
import { sendDiscussion } from "../remote/requests.remote.ts";
import { discussionFormSchema, messageFailures } from "../schemas/discussion.schema.ts";
import { usePreflightIssues } from "./use-preflight-issues.svelte.ts";
import type { SubmitLock } from "./use-submit-lock.svelte.ts";

export type DiscussionFormHandle = ReturnType<typeof sendDiscussion.for>;

export interface Discussion {
  /** The form to spread on the `<form>`; its fields `id` and `text` are hidden inputs. */
  readonly form: DiscussionFormHandle;
  /** On the `<form>` too: it notes what each submit is missing. */
  readonly submits: Attachment<HTMLFormElement>;
  readonly text: string;
  /** A preflight issue goes once the text is corrected; the server's refusals stay. */
  setText(text: string): void;
  /** Submitting does nothing now: a message or the answer is on its way. */
  readonly blocked: boolean;
  /** Why the last message was refused or not sent, until the next one is submitted. */
  readonly error: string | undefined;
}

type Submitted = Parameters<Parameters<DiscussionFormHandle["enhance"]>[0]>[0];

class DiscussionState implements Discussion {
  readonly #key: string;
  readonly form: DiscussionFormHandle;
  #text = $state("");
  readonly #lock: SubmitLock;
  readonly #id: () => string;
  readonly #preflight = usePreflightIssues();
  #failed = $state(false);

  constructor(id: () => string, instance: string, lock: SubmitLock) {
    this.#lock = lock;
    this.#id = id;
    this.#key = $derived(`${id()}@${instance}`);
    this.form = $derived.by(() => {
      const form = sendDiscussion.for(this.#key);
      form.preflight(discussionFormSchema);
      form.enhance(this.#submit);
      return form;
    });
  }

  get text(): string {
    return this.#text;
  }

  get blocked(): boolean {
    return this.#lock.sending !== undefined;
  }

  get error(): string | undefined {
    const { fields } = this.form;
    const issues = [...(fields.text.issues() ?? []), ...(fields.issues() ?? [])];
    const [shown] = this.#preflight.shown(issues.map(({ message }) => message));
    return shown ?? (this.#failed ? REFUSAL_COPY.messageNotSent : undefined);
  }

  setText = (text: string): void => {
    this.#text = text;
    this.#preflight.edited(this.#failures());
  };

  submits = (form: HTMLFormElement): (() => void) =>
    on(form, "submit", () => {
      this.#failed = false;
      this.#preflight.submitted(this.#failures());
    });

  #failures(): readonly string[] {
    return messageFailures({ id: this.#id(), text: this.#text });
  }

  readonly #submit = async (form: Submitted): Promise<void> => {
    if (this.blocked) return;
    const sentText = this.#text;
    const outcome = await this.#lock.hold("message", () =>
      submitWithStack(form, { mutations: dialogMutations, watches: activeWatches }),
    );
    this.#failed = outcome === "failed";
    if (outcome === "accepted" && this.#text === sentText) this.#text = "";
  };
}

/**
 * The message box of request `id`. `instance` names the dialog (`$props.id()`): one request may be
 * open twice. `lock` is shared with the answer form.
 */
export function useDiscussion(id: () => string, instance: string, lock: SubmitLock): Discussion {
  return new DiscussionState(id, instance, lock);
}
