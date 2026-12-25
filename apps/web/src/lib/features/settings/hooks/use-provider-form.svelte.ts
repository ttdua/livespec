import type { Attachment } from "svelte/attachments";
import { availableBuiltins, nameAfterChoice, type BuiltinChoice } from "../domain/providers.ts";
import {
  clearOrchestratorProviderKey,
  getOrchestratorProviders,
  saveOrchestratorProvider,
} from "../remote/orchestrator-providers.remote.ts";
import { providerFormSchema } from "../schemas/orchestrator-provider.schema.ts";
import { createOriginGuard, UNASKED, type OriginGuard } from "./origin-guard.ts";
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
  #clearGone = $state<string>();
  readonly #guardState = $state({ current: UNASKED });
  readonly #guard: OriginGuard;
  readonly #opening: ProviderOpening;
  readonly form: ProviderSaveHandle;
  readonly clear: ProviderClearKeyHandle;
  readonly firstBuiltin: BuiltinChoice | undefined;

  constructor(opening: ProviderOpening, saved: () => void) {
    this.#opening = opening;
    this.#guard = createOriginGuard({
      stored: () => this.#stored,
      submit: () => this.#submit(),
      state: this.#guardState,
    });
    this.form = coveredForm(
      saveOrchestratorProvider.for(opening.key).preflight(providerFormSchema),
      { before: () => this.#guard.mayLeave(this.#typedUrl), saved },
    );
    this.clear = coveredForm(clearOrchestratorProviderKey.for(opening.key), {
      before: () => this.#guard.clearStarts(),
      saved: () => this.#guard.clearAccepted(),
      gone: (message) => {
        this.#clearGone = message;
        this.#guard.withdraw();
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
    return this.#guard.question;
  }

  get keyCleared() {
    return this.#guard.keyCleared;
  }

  keepKey = (): void => this.#guard.keep();

  urlEdited = (): void => this.#guard.withdraw();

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

  get #typedUrl(): string {
    const { provider } = this.#opening;
    const shown = provider?.kind === "custom" ? provider.baseUrl : "";
    return this.form.fields.baseUrl.value() ?? shown;
  }
}

/** The form of one opening; `saved` is called after an accepted save. */
export function useProviderForm(opening: ProviderOpening, saved: () => void): ProviderFormHook {
  return new ProviderFormState(opening, saved);
}
