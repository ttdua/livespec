<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { issuesAt, type FormFieldIssue } from "../domain/issues.ts";
  import type { FormRowList } from "../hooks/use-form-rows.svelte.ts";
  import { EMPTY_MODEL, type ModelDraft } from "../hooks/use-open-provider.svelte.ts";
  import type { ProviderSaveHandle } from "../hooks/use-provider-form.svelte.ts";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    fields: ProviderSaveHandle["fields"]["models"];
    models: FormRowList<ModelDraft>;
    issues: readonly FormFieldIssue[] | undefined;
  }

  let { fields, models, issues }: Props = $props();
  const of = (index: number, name: string) => issuesAt(issues, ["models", index, name]);
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

{#each models.rows as row, position (row.index)}
  {const field = $derived(fields[row.index])}
  {#if field !== undefined}
    <fieldset {@attach models.reveal(row)} class="flex flex-col gap-2 rounded-lg border p-3">
      <legend class="px-1 text-xs font-medium">Model {position + 1}</legend>
      <SettingsField label="Model id" issues={of(row.index, "id")}>
        {#snippet control(aria)}
          <input {...field.id.as("text", row.initial.id)} {...aria} class={inputClass} />
        {/snippet}
      </SettingsField>
      <SettingsField label="Model name" issues={of(row.index, "name")}>
        {#snippet control(aria)}
          <input {...field.name.as("text", row.initial.name)} {...aria} class={inputClass} />
        {/snippet}
      </SettingsField>
      <SettingsField label="Context window" issues={of(row.index, "contextWindow")}>
        {#snippet control(aria)}
          <input
            {...field.contextWindow.as("number", row.initial.contextWindow)}
            {...aria}
            step="any"
            class={inputClass}
          />
        {/snippet}
      </SettingsField>
      <SettingsField
        label="Maximum output"
        note="In tokens; no provider reports it."
        issues={of(row.index, "maxTokens")}
      >
        {#snippet control(aria)}
          <input
            {...field.maxTokens.as("number", row.initial.maxTokens)}
            {...aria}
            step="any"
            class={inputClass}
          />
        {/snippet}
      </SettingsField>
      <label class="flex items-center gap-2 text-sm">
        <input {...field.reasoning.as("checkbox", row.initial.reasoning)} />
        Reasoning
      </label>
      <div>
        <Button type="button" size="xs" variant="outline" onclick={() => models.remove(row.index)}>
          Remove model<span class="sr-only"> {position + 1}</span>
        </Button>
      </div>
    </fieldset>
  {/if}
{/each}
<div>
  <Button
    type="button"
    size="xs"
    variant="outline"
    onclick={() => models.add(EMPTY_MODEL)}
    {@attach models.adder}>Add a model</Button
  >
</div>
