<script lang="ts">
  import { useFailedEffects } from "../hooks/use-failed-effects.svelte.ts";
  import FailedEffectRow from "./FailedEffectRow.svelte";

  const failed = useFailedEffects();
  const effects = $derived(await failed.effects);
</script>

<section class="flex flex-col gap-3" aria-labelledby="failed-effects-title">
  <h2 id="failed-effects-title" class="text-lg font-medium">Failed effects</h2>
  {#if effects.length === 0}
    <p class="text-muted-foreground text-sm">No failed effects.</p>
  {:else}
    <ul class="flex flex-col gap-2">
      {#each effects as effect (effect.id)}
        <FailedEffectRow {effect} form={failed.retry(effect.id)} />
      {/each}
    </ul>
  {/if}
</section>
