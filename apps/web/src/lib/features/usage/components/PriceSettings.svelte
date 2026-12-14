<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import type { PriceForms } from "../hooks/use-price-forms.svelte.ts";

  interface Props {
    forms: PriceForms;
  }

  let { forms }: Props = $props();
  const id = $props.id();
  const rates = $derived(forms.overrideFields.rates);
  const prices = $derived(await forms.prices);
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

{#snippet issues(list: { message: string }[] | undefined)}
  {#each list ?? [] as issue (issue.message)}
    <p role="alert" class="text-destructive text-xs">{issue.message}</p>
  {/each}
{/snippet}

<section class="flex flex-col gap-4" aria-labelledby="{id}-title">
  <h3 id="{id}-title" class="font-medium">Price settings</h3>
  <div>
    <h4 class="text-sm font-medium">Price overrides (USD per million tokens)</h4>
    <ul class="text-sm">
      {#each prices.overrides as override (override.modelId)}
        <li class="flex items-center gap-2">
          <span>
            {override.modelId}: input {override.rates.input}, output {override.rates.output}, cache
            read {override.rates.cacheRead}, cache write {override.rates.cacheWrite}
          </span>
          <form {...forms.removeOverrideForm}>
            <input {...forms.removeOverrideFields.modelId.as("hidden", override.modelId)} />
            <Button type="submit" size="xs" variant="outline">Remove</Button>
          </form>
        </li>
      {:else}
        <li class="text-muted-foreground">None</li>
      {/each}
    </ul>
    <form {...forms.overrideForm} class="mt-2 flex flex-wrap items-end gap-2">
      <label class="flex flex-col text-xs">
        Model id
        <input {...forms.overrideFields.modelId.as("text")} class={inputClass} />
        {@render issues(forms.overrideFields.modelId.issues())}
      </label>
      <label class="flex flex-col text-xs">
        Input
        <input {...rates.input.as("number")} step="any" class={inputClass} />
        {@render issues(rates.input.issues())}
      </label>
      <label class="flex flex-col text-xs">
        Output
        <input {...rates.output.as("number")} step="any" class={inputClass} />
        {@render issues(rates.output.issues())}
      </label>
      <label class="flex flex-col text-xs">
        Cache read
        <input {...rates.cacheRead.as("number")} step="any" class={inputClass} />
        {@render issues(rates.cacheRead.issues())}
      </label>
      <label class="flex flex-col text-xs">
        Cache write
        <input {...rates.cacheWrite.as("number")} step="any" class={inputClass} />
        {@render issues(rates.cacheWrite.issues())}
      </label>
      <Button type="submit" size="sm">Set price</Button>
    </form>
    {@render issues(forms.overrideFields.allIssues())}
  </div>

  <div>
    <h4 class="text-sm font-medium">Model aliases</h4>
    <ul class="text-sm">
      {#each prices.aliases as alias (alias.from)}
        <li class="flex items-center gap-2">
          <span>{alias.from} → {alias.to}</span>
          <form {...forms.removeAliasForm}>
            <input {...forms.removeAliasFields.from.as("hidden", alias.from)} />
            <Button type="submit" size="xs" variant="outline">Remove</Button>
          </form>
        </li>
      {:else}
        <li class="text-muted-foreground">None</li>
      {/each}
    </ul>
    <form {...forms.aliasForm} class="mt-2 flex flex-wrap items-end gap-2">
      <label class="flex flex-col text-xs">
        From
        <input {...forms.aliasFields.from.as("text")} class={inputClass} />
        {@render issues(forms.aliasFields.from.issues())}
      </label>
      <label class="flex flex-col text-xs">
        To
        <input {...forms.aliasFields.to.as("text")} class={inputClass} />
        {@render issues(forms.aliasFields.to.issues())}
      </label>
      <Button type="submit" size="sm">Set alias</Button>
    </form>
  </div>
</section>
