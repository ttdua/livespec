<script lang="ts">
  import type { ProviderView } from "@livespec/model-pools";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { removeProviderPrompt } from "../domain/copy.ts";
  import { keyStateText } from "../domain/format.ts";
  import { poolModelName } from "../domain/providers.ts";
  import { useDeleteConfirmation } from "../hooks/use-delete-confirmation.svelte.ts";
  import type { OpenProvider } from "../hooks/use-open-provider.svelte.ts";
  import type { Providers } from "../hooks/use-providers.svelte.ts";
  import DiscoveredModels from "./DiscoveredModels.svelte";
  import FieldIssues from "./FieldIssues.svelte";
  import ProviderKeyForm from "./ProviderKeyForm.svelte";

  interface Props {
    provider: ProviderView;
    providers: Providers;
    editor: OpenProvider;
  }

  let { provider, providers, editor }: Props = $props();
  const id = $derived(provider.id);
  const remove = $derived(providers.remove(id));
  const confirmation = useDeleteConfirmation(() => false);
</script>

<li class="flex flex-col gap-2 rounded-lg border p-3" aria-label={id}>
  <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
    <strong>{id}</strong>
    <span>{provider.name}</span>
    <span>{provider.kind === "builtin" ? "Built-in" : "Custom"}</span>
    {#if provider.kind === "custom"}
      <span class="text-muted-foreground break-all">{provider.baseUrl}</span>
    {/if}
    <span role="status">{keyStateText(provider.keyState)}</span>
  </div>
  <ul class="flex flex-col gap-1 text-sm" aria-label="Pool models of {id}">
    {#each provider.poolModels as model (model.ref.modelId)}
      {const form = $derived(providers.removeModel(model.ref.modelId))}
      <li>
        <form {...form} class="flex flex-wrap items-baseline gap-3">
          <input {...form.fields.modelId.as("hidden", model.ref.modelId)} />
          <span>{poolModelName(id, model.ref.modelId)}</span>
          {#if model.notes !== ""}<span class="text-muted-foreground">{model.notes}</span>{/if}
          <Button type="submit" size="xs" variant="outline" disabled={form.pending > 0}>
            Remove<span class="sr-only"> {model.ref.modelId}</span>
          </Button>
          <FieldIssues issues={form.fields.allIssues() ?? []} />
        </form>
      </li>
    {:else}
      <li class="text-muted-foreground">No pool models yet.</li>
    {/each}
  </ul>
  {#if provider.keyState !== "not-needed"}
    <ProviderKeyForm {provider} {providers} />
  {/if}
  <DiscoveredModels {provider} {providers} {editor} />
  <div class="flex flex-wrap items-start gap-3">
    <Button
      type="button"
      size="xs"
      variant="outline"
      onclick={(e) => editor.edit(provider, e.currentTarget)}
    >
      Edit<span class="sr-only"> {id}</span>
    </Button>
    <form {...remove} class="flex flex-col gap-1">
      <input {...remove.fields.id.as("hidden", id)} />
      {#if confirmation.confirming}
        <p role="alert" class="text-sm">{removeProviderPrompt(id)}</p>
        <div class="flex gap-2">
          <Button
            type="submit"
            size="xs"
            variant="destructive"
            disabled={remove.pending > 0}
            {@attach confirmation.focusOnMount}
          >
            Confirm<span class="sr-only"> removing {id}</span>
          </Button>
          <Button type="button" size="xs" variant="outline" onclick={() => confirmation.cancel()}>
            Cancel<span class="sr-only"> removing {id}</span>
          </Button>
        </div>
      {:else}
        <Button
          type="button"
          size="xs"
          variant="outline"
          onclick={() => confirmation.open()}
          {@attach confirmation.focusIfRestored}
        >
          Remove<span class="sr-only"> {id}</span>
        </Button>
      {/if}
      <FieldIssues issues={remove.fields.allIssues() ?? []} />
    </form>
  </div>
</li>
