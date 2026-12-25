import type { DiscoveredModel, ProviderModel, ProviderView } from "@livespec/model-pools";
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { createEditorFocus } from "./editor-focus.ts";
import { useFormRows, type FormRowList } from "./use-form-rows.svelte.ts";

/** What a model row starts with; an absent number is an empty field. */
export type ModelDraft = Omit<ProviderModel, "contextWindow" | "maxTokens"> &
  Partial<Pick<ProviderModel, "contextWindow" | "maxTokens">>;
export type HeaderDraft = { readonly name: string; readonly value: string };

export const EMPTY_MODEL: ModelDraft = { id: "", name: "", reasoning: false };
export const EMPTY_HEADER: HeaderDraft = { name: "", value: "" };

/** One opening of the provider form. */
export interface ProviderOpening {
  /** The instance key of the form, new for every opening. */
  readonly key: string;
  /** The provider as it was at the opening; `null` when one is added. */
  readonly provider: ProviderView | null;
  readonly models: FormRowList<ModelDraft>;
  readonly headers: FormRowList<HeaderDraft>;
}

export interface OpenProvider {
  readonly opening: ProviderOpening | null;
  /** Opens the form for a new provider; `trigger` gets the focus back when the form closes. */
  add(trigger: HTMLElement): void;
  edit(provider: ProviderView, trigger: HTMLElement): void;
  /**
   * Adds a row for a discovered model to the form of `provider`, which is opened unless it already
   * is the open one.
   */
  declare(provider: ProviderView, model: DiscoveredModel, trigger: HTMLElement): void;
  /** Closes the form; with `opening`, only when that one is still open. */
  close(opening?: ProviderOpening): void;
  readonly reveal: Attachment<HTMLElement>;
  /** Marks the section heading, focused when the trigger is gone. */
  readonly heading: Attachment<HTMLElement>;
}

let openings = 0;

function openingOf(provider: ProviderView | null): ProviderOpening {
  const custom = provider?.kind === "custom" ? provider : undefined;
  return {
    key: `${provider?.id ?? ""}#${++openings}`,
    provider,
    models: useFormRows<ModelDraft>(custom?.models ?? []),
    headers: useFormRows<HeaderDraft>(
      Object.entries(custom?.headers ?? {}).map(([name, value]) => ({ name, value })),
    ),
  };
}

class OpenProviderState implements OpenProvider {
  #opening = $state.raw<ProviderOpening | null>(null);
  readonly #focus = createEditorFocus();
  readonly heading = this.#focus.fallback;

  get opening() {
    return this.#opening;
  }

  add = (trigger: HTMLElement): void => this.#open(null, trigger);

  edit = (provider: ProviderView, trigger: HTMLElement): void => this.#open(provider, trigger);

  declare = (provider: ProviderView, model: DiscoveredModel, trigger: HTMLElement): void => {
    if (this.#opening?.provider?.id === provider.id) this.#focus.opened(trigger);
    else this.#open(provider, trigger);
    this.#opening?.models.add({ ...EMPTY_MODEL, ...model });
  };

  close = (opening?: ProviderOpening): void => {
    if (this.#opening === null || (opening !== undefined && opening !== this.#opening)) return;
    this.#opening = null;
    this.#focus.closed();
  };

  /** A form opened with an added row leaves the focus to that row. */
  reveal: Attachment<HTMLElement> = (node) => {
    const declares = untrack(() => this.#opening?.models.rows.some((row) => row.added));
    if (declares !== true) this.#focus.reveal(node);
  };

  #open(provider: ProviderView | null, trigger: HTMLElement): void {
    this.#focus.opened(trigger);
    this.#opening = openingOf(provider);
  }
}

export function useOpenProvider(): OpenProvider {
  return new OpenProviderState();
}
