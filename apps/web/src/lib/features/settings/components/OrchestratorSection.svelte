<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useOpenProvider } from "../hooks/use-open-provider.svelte.ts";
  import { useProviders } from "../hooks/use-providers.svelte.ts";
  import PoolModelForm from "./PoolModelForm.svelte";
  import ProviderForm from "./ProviderForm.svelte";
  import ProviderRow from "./ProviderRow.svelte";

  const providers = useProviders();
  const listing = $derived(await providers.listing);
  const vanished = $derived(providers.vanished);
  const editor = useOpenProvider();
</script>

<section class="flex flex-col gap-3" aria-labelledby="orchestrator-title">
  <h2
    {@attach editor.heading}
    {@attach providers.heading}
    id="orchestrator-title"
    tabindex="-1"
    class="text-lg font-medium"
  >
    Orchestrator models
  </h2>
  {#if vanished !== null}
    <p role="alert" class="text-destructive text-xs">{vanished.id}: {vanished.message}</p>
  {/if}
  <ul class="flex flex-col gap-3">
    {#each listing.providers as provider (provider.id)}
      <ProviderRow {provider} {providers} {editor} />
    {:else}
      <li class="text-muted-foreground text-sm">No providers yet.</li>
    {/each}
  </ul>
  <div>
    <Button type="button" size="sm" variant="outline" onclick={(e) => editor.add(e.currentTarget)}
      >Add a provider</Button
    >
  </div>
  {#if editor.opening !== null}
    {#key editor.opening}
      <div {@attach editor.reveal}>
        <ProviderForm opening={editor.opening} close={editor.close} />
      </div>
    {/key}
  {/if}
  {#if listing.providers.length > 0}
    <PoolModelForm form={providers.addModel} />
  {/if}
</section>
