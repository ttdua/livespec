import type { Attachment } from "svelte/attachments";
import { stillVanished } from "../domain/format.ts";
import {
  addOrchestratorPoolModel,
  clearOrchestratorProviderKey,
  getOrchestratorProviders,
  removeOrchestratorPoolModel,
  removeOrchestratorProvider,
  setOrchestratorProviderKey,
} from "../remote/orchestrator-providers.remote.ts";
import {
  poolModelAddFormSchema,
  providerKeyFormSchema,
} from "../schemas/orchestrator-provider.schema.ts";
import { createEditorFocus } from "./editor-focus.ts";
import { coveredForm } from "./pool-mutations.ts";

export type ProviderRemoveHandle = ReturnType<typeof removeOrchestratorProvider.for>;
export type ProviderKeyHandle = ReturnType<typeof setOrchestratorProviderKey.for>;
export type ProviderClearKeyHandle = ReturnType<typeof clearOrchestratorProviderKey.for>;
export type PoolModelAddHandle = typeof addOrchestratorPoolModel;
export type DiscoveredAddHandle = ReturnType<typeof addOrchestratorPoolModel.for>;
export type PoolModelRemoveHandle = ReturnType<typeof removeOrchestratorPoolModel.for>;

export interface Providers {
  readonly listing: ReturnType<typeof getOrchestratorProviders>;
  /** A provider a row form found removed and the list no longer holds, with the refusal. */
  readonly vanished: { readonly id: string; readonly message: string } | null;
  /** Marks the section heading, focused after a provider or a pool model was removed. */
  readonly heading: Attachment<HTMLElement>;
  remove(id: string): ProviderRemoveHandle;
  /** The key form; the typed key leaves the page when it is sent, whatever the answer. */
  setKey(id: string): ProviderKeyHandle;
  clearKey(id: string): ProviderClearKeyHandle;
  readonly addModel: PoolModelAddHandle;
  /** The form that adds one discovered model. */
  addDiscovered(modelId: string): DiscoveredAddHandle;
  removeModel(modelId: string): PoolModelRemoveHandle;
}

class ProvidersState implements Providers {
  #vanished = $state.raw<Providers["vanished"]>(null);
  readonly #focus = createEditorFocus();
  readonly heading = this.#focus.fallback;

  get listing() {
    return getOrchestratorProviders();
  }

  get vanished() {
    return stillVanished(this.#vanished, this.listing.current?.providers);
  }

  get addModel() {
    return coveredForm(addOrchestratorPoolModel.preflight(poolModelAddFormSchema));
  }

  remove = (id: string): ProviderRemoveHandle =>
    coveredForm(removeOrchestratorProvider.for(id), {
      ...this.#row(id),
      saved: () => this.#focus.closed(),
    });

  setKey = (id: string): ProviderKeyHandle => {
    const form = setOrchestratorProviderKey.for(id).preflight(providerKeyFormSchema);
    return coveredForm(form, {
      ...this.#row(id),
      before: () => {
        form.fields._key.set("");
        return true;
      },
    });
  };

  clearKey = (id: string): ProviderClearKeyHandle =>
    coveredForm(clearOrchestratorProviderKey.for(id), this.#row(id));

  addDiscovered = (modelId: string): DiscoveredAddHandle =>
    coveredForm(addOrchestratorPoolModel.for(modelId));

  removeModel = (modelId: string): PoolModelRemoveHandle =>
    coveredForm(removeOrchestratorPoolModel.for(modelId), { saved: () => this.#focus.closed() });

  #row(id: string) {
    return {
      gone: (message: string) => {
        this.#vanished = { id, message };
      },
    };
  }
}

export function useProviders(): Providers {
  return new ProvidersState();
}
