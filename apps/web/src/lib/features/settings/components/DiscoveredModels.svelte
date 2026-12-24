<script lang="ts">
  import type { ProviderView } from "@livespec/model-pools";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { discoveredAction } from "../domain/providers.ts";
  import { useDiscovery } from "../hooks/use-discovery.svelte.ts";
  import type { OpenProvider } from "../hooks/use-open-provider.svelte.ts";
  import type { Providers } from "../hooks/use-providers.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    provider: ProviderView;
    providers: Providers;
    editor: OpenProvider;
  }

  let { provider, providers, editor }: Props = $props();
  const discovery = useDiscovery(() => provider.id);
  const found = $derived(discovery.state);
</script>

<div class="flex flex-col gap-2 text-sm">
  <div class="flex flex-wrap items-baseline gap-3">
    <Button type="button" size="xs" variant="outline" onclick={discovery.discover}>
      Discover models<span class="sr-only"> of {provider.id}</span>
    </Button>
    <p role="status" class="text-muted-foreground text-xs">
      {#if found.pending}
        Discovering…
      {:else if found.models !== null}
        {found.models.length} found
      {/if}
    </p>
  </div>
  {#if found.refusal !== null}
    <p role="alert" class="text-destructive text-xs">{found.refusal}</p>
  {/if}
  {#if found.models !== null && found.models.length > 0}
    <ul
      class="flex max-h-80 flex-col gap-1 overflow-y-auto"
      aria-label="Discovered models of {provider.id}"
    >
      {#each found.models as model (model.id)}
        {const poolId = $derived(`${provider.id}/${model.id}`)}
        {const action = $derived(discoveredAction(provider, model.id))}
        <li class="flex flex-wrap items-baseline gap-3">
          <span>{model.id}</span>
          {#if action === "add"}
            {const form = $derived(providers.addDiscovered(poolId))}
            <form {...form} class="flex flex-wrap items-baseline gap-2">
              <input {...form.fields.modelId.as("hidden", poolId)} />
              <Button type="submit" size="xs" variant="outline" disabled={form.pending > 0}>
                Add to pool<span class="sr-only"> {poolId}</span>
              </Button>
              <FieldIssues issues={form.fields.allIssues() ?? []} />
            </form>
          {:else if action === "declare"}
            <Button
              type="button"
              size="xs"
              variant="outline"
              onclick={(e) => editor.declare(provider, model, e.currentTarget)}
            >
              Declare<span class="sr-only"> {poolId}</span>
            </Button>
          {:else}
            <span class="text-muted-foreground">In the pool</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
