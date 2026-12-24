import type { Attachment } from "svelte/attachments";
import { originToConfirm } from "../domain/provider-origin.ts";
import { availableBuiltins, nameAfterChoice, type BuiltinChoice } from "../domain/providers.ts";
import {
  clearOrchestratorProviderKey,
  getOrchestratorProviders,
  saveOrchestratorProvider,
} from "../remote/orchestrator-providers.remote.ts";
import { providerFormSchema } from "../schemas/orchestrator-provider.schema.ts";
import { coveredForm } from "./pool-mutations.ts";
import type { ProviderOpening } from "./use-open-provider.svelte.ts";
import type { ProviderClearKeyHandle } from "./use-providers.svelte.ts";

export type ProviderSaveHandle = ReturnType<typeof saveOrchestratorProvider.for>;

export interface ProviderFormHook {
  readonly form: ProviderSaveHandle;
  /** Clears the key, then saves; its element must be on the page while `question` is set. */
  readonly clear: ProviderClearKeyHandle;
  readonly kind: "builtin" | "custom";
  /** The built-in providers to choose from, and the one a new form starts with. */
  readonly builtins: readonly BuiltinChoice[];
  readonly firstBuiltin: BuiltinChoice | undefined;
  /** The refusal because the provider no longer exists. */
  readonly gone: string | undefined;
  /** The new origin the key would be sent to, while the user has not chosen what happens to it. */
  readonly question: string | null;
  /** Whether this form cleared the key and it is still not set. */
  readonly keyCleared: boolean;
  /** Answers the question: saves with the key. */
  readonly keepKey: () => void;
  /** Withdraws the question and an earlier answer; call it when the base URL is edited. */
  readonly urlEdited: () => void;
  readonly kindChosen: () => void;
  readonly builtinChosen: () => void;
  readonly focus: Attachment<HTMLElement>;
}

class ProviderFormState implements ProviderFormHook {
  #question = $state<string | null>(null);
  #cleared = $state(false);
  #clearGone = $state<string>();
  #kept: string | null = null;
  /** The origin the running clear was asked for. */
  #clearing: string | null = null;
  readonly #opening: ProviderOpening;
  readonly form: ProviderSaveHandle;
  readonly clear: ProviderClearKeyHandle;
  readonly firstBuiltin: BuiltinChoice | undefined;

  constructor(opening: ProviderOpening, saved: () => void) {
    this.#opening = opening;
    this.form = coveredForm(
      saveOrchestratorProvider.for(opening.key).preflight(providerFormSchema),
      { before: this.#mayLeave, saved },
    );
    this.clear = coveredForm(clearOrchestratorProviderKey.for(opening.key), {
      before: () => {
        this.#clearing = this.#question;
        return this.#question !== null;
      },
      saved: this.#saveCleared,
      gone: (message) => {
        this.#clearGone = message;
        this.#question = null;
      },
    });
    this.firstBuiltin = this.builtins[0];
  }

  get kind() {
    return this.form.fields.kind.value() ?? this.#opening.provider?.kind ?? "builtin";
  }

  get builtins() {
    const listing = getOrchestratorProviders().current;
    const chosen = this.form.fields.id.value() ?? this.firstBuiltin?.id;
    return availableBuiltins(listing?.builtin ?? [], listing?.providers ?? [], chosen);
  }

  get gone() {
    return this.form.result?.gone ?? this.#clearGone;
  }

  get question() {
    return this.#question;
  }

  get keyCleared() {
    return this.#cleared && this.#stored?.hasKey !== true;
  }

  keepKey = (): void => {
    this.#kept = this.#question;
    this.#question = null;
    this.#submit();
  };

  urlEdited = (): void => {
    this.#kept = null;
    this.#question = null;
  };

  kindChosen = (): void => {
    const first = this.kind === "builtin" ? this.firstBuiltin : undefined;
    this.form.fields.id.set(first?.id ?? "");
    this.form.fields.name.set(first?.name ?? "");
  };

  builtinChosen = (): void => {
    const { id, name } = this.form.fields;
    const typed = name.value() ?? this.firstBuiltin?.name ?? "";
    name.set(nameAfterChoice(typed, this.builtins, id.value() ?? ""));
  };

  focus: Attachment<HTMLElement> = (node) => {
    node.focus();
  };

  /** The answered question leaves the page, so the form takes its focus. */
  #submit(): void {
    this.form.element?.focus();
    this.form.element?.requestSubmit();
  }

  /** The provider as the list has it now: another tab may have set its key or moved its URL. */
  get #stored(): { readonly baseUrl: string; readonly hasKey: boolean } | undefined {
    const id = this.#opening.provider?.id;
    const now = getOrchestratorProviders().current?.providers.find((p) => p.id === id);
    if (now?.kind !== "custom") return undefined;
    return { baseUrl: now.baseUrl, hasKey: now.keyState === "set" };
  }

  #mayLeave = (): boolean => {
    const { provider } = this.#opening;
    const shown = provider?.kind === "custom" ? provider.baseUrl : "";
    const typed = this.form.fields.baseUrl.value() ?? shown;
    this.#question = originToConfirm(this.#stored, typed, this.#kept);
    return this.#question === null;
  };

  /** Saves after the clear, unless the question it answered was withdrawn meanwhile. */
  #saveCleared = (): void => {
    this.#cleared = true;
    if (this.#question === null || this.#question !== this.#clearing) return;
    this.#question = null;
    this.#submit();
  };
}

/** The form of one opening; `saved` is called after an accepted save. */
export function useProviderForm(opening: ProviderOpening, saved: () => void): ProviderFormHook {
  return new ProviderFormState(opening, saved);
}
