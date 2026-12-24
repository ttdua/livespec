<script lang="ts">
  import type { ProviderView } from "@livespec/model-pools";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import type { Providers } from "../hooks/use-providers.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    provider: ProviderView;
    providers: Providers;
  }

  let { provider, providers }: Props = $props();
  const id = $derived(provider.id);
  const set = $derived(providers.setKey(id));
  const clear = $derived(providers.clearKey(id));
</script>

<div class="flex flex-wrap items-end gap-3">
  <form {...set} class="flex flex-wrap items-end gap-2">
    <input {...set.fields.providerId.as("hidden", id)} />
    <SettingsField label="Key of {id}" issues={set.fields.allIssues()}>
      {#snippet control(aria)}
        <input
          {...set.fields._key.as("password")}
          {...aria}
          autocomplete="off"
          class="border-input bg-background h-8 rounded-lg border px-2 text-sm"
        />
      {/snippet}
    </SettingsField>
    <Button type="submit" size="xs" variant="outline" disabled={set.pending > 0}>
      Set key<span class="sr-only"> of {id}</span>
    </Button>
  </form>
  {#if provider.keyState === "set"}
    <form {...clear} class="flex flex-col gap-1">
      <input {...clear.fields.providerId.as("hidden", id)} />
      <Button type="submit" size="xs" variant="outline" disabled={clear.pending > 0}>
        Clear key<span class="sr-only"> of {id}</span>
      </Button>
      <FieldIssues issues={clear.fields.allIssues() ?? []} />
    </form>
  {/if}
</div>
