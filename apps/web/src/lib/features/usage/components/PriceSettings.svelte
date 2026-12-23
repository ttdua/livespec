<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import RemoveRowForm from "./RemoveRowForm.svelte";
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

{#snippet issues(list: { message: string }[] | undefined, errorId: string)}
  {#each list ?? [] as issue, i (i)}
    <p id="{errorId}-{i}" role="alert" class="text-destructive text-xs">{issue.message}</p>
  {/each}
{/snippet}

{#snippet field(
  label: string,
  props: Record<string, unknown>,
  list: { message: string }[] | undefined,
  name: string,
)}
  <div class="flex flex-col text-xs">
    <label class="flex flex-col">
      {label}
      <input
        {...props}
        class={inputClass}
        aria-invalid={list === undefined ? undefined : "true"}
        aria-describedby={list === undefined || list.length === 0 ? undefined : `${id}-${name}-0`}
      />
    </label>
    {@render issues(list, `${id}-${name}`)}
  </div>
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
          <RemoveRowForm row={forms.removeOverride(override.modelId)} />
        </li>
      {:else}
        <li class="text-muted-foreground">None</li>
      {/each}
    </ul>
    <form {...forms.overrideForm} class="mt-2 flex flex-wrap items-end gap-2">
      {@render field(
        "Model id",
        forms.overrideFields.modelId.as("text"),
        forms.overrideFields.modelId.issues(),
        "model",
      )}
      {@render field(
        "Input",
        { ...rates.input.as("number"), step: "any" },
        rates.input.issues(),
        "input",
      )}
      {@render field(
        "Output",
        { ...rates.output.as("number"), step: "any" },
        rates.output.issues(),
        "output",
      )}
      {@render field(
        "Cache read",
        { ...rates.cacheRead.as("number"), step: "any" },
        rates.cacheRead.issues(),
        "cache-read",
      )}
      {@render field(
        "Cache write",
        { ...rates.cacheWrite.as("number"), step: "any" },
        rates.cacheWrite.issues(),
        "cache-write",
      )}
      <Button type="submit" size="sm">Set price</Button>
    </form>
    {@render issues(
      forms.overrideFields.allIssues()?.filter((i) => i.path.length === 0),
      `${id}-form`,
    )}
  </div>

  <div>
    <h4 class="text-sm font-medium">Model aliases</h4>
    <ul class="text-sm">
      {#each prices.aliases as alias (alias.from)}
        <li class="flex items-center gap-2">
          <span>{alias.from} → {alias.to}</span>
          <RemoveRowForm row={forms.removeAlias(alias.from)} />
        </li>
      {:else}
        <li class="text-muted-foreground">None</li>
      {/each}
    </ul>
    <form {...forms.aliasForm} class="mt-2 flex flex-wrap items-end gap-2">
      {@render field(
        "From",
        forms.aliasFields.from.as("text"),
        forms.aliasFields.from.issues(),
        "alias-from",
      )}
      {@render field(
        "To",
        forms.aliasFields.to.as("text"),
        forms.aliasFields.to.issues(),
        "alias-to",
      )}
      <Button type="submit" size="sm">Set alias</Button>
    </form>
  </div>
</section>
