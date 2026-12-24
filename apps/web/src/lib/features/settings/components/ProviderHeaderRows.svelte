<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { HEADERS_HINT } from "../domain/copy.ts";
  import { issuesAt, type FormFieldIssue } from "../domain/issues.ts";
  import type { FormRowList } from "../hooks/use-form-rows.svelte.ts";
  import { EMPTY_HEADER, type HeaderDraft } from "../hooks/use-open-provider.svelte.ts";
  import type { ProviderSaveHandle } from "../hooks/use-provider-form.svelte.ts";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    fields: ProviderSaveHandle["fields"]["headers"];
    headers: FormRowList<HeaderDraft>;
    issues: readonly FormFieldIssue[] | undefined;
  }

  let { fields, headers, issues }: Props = $props();
  const of = (index: number, name: string) => issuesAt(issues, ["headers", index, name]);
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

{#each headers.rows as row, position (row.index)}
  {const field = $derived(fields[row.index])}
  {#if field !== undefined}
    <fieldset {@attach headers.reveal(row)} class="flex flex-col gap-2 rounded-lg border p-3">
      <legend class="px-1 text-xs font-medium">Header {position + 1}</legend>
      <SettingsField label="Header name" issues={of(row.index, "name")}>
        {#snippet control(aria)}
          <input {...field.name.as("text", row.initial.name)} {...aria} class={inputClass} />
        {/snippet}
      </SettingsField>
      <SettingsField label="Header value" note={HEADERS_HINT} issues={of(row.index, "value")}>
        {#snippet control(aria)}
          <input {...field.value.as("text", row.initial.value)} {...aria} class={inputClass} />
        {/snippet}
      </SettingsField>
      <div>
        <Button type="button" size="xs" variant="outline" onclick={() => headers.remove(row.index)}>
          Remove header<span class="sr-only"> {position + 1}</span>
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
    onclick={() => headers.add(EMPTY_HEADER)}
    {@attach headers.adder}>Add a header</Button
  >
</div>
