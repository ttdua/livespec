<script lang="ts">
  import type { DeciderEntry } from "@livespec/decider-system-one";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { KEY_VARIABLE_HINT } from "../domain/copy.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import type { DeciderSaveForm } from "../hooks/use-deciders.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    form: DeciderSaveForm;
    /** The entry to edit; none for the add form. */
    entry?: DeciderEntry;
  }

  let { form, entry }: Props = $props();
  const fields = $derived(form.form.fields);
  const all = $derived(fields.allIssues());
  const result = $derived(form.form.result);
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

<form
  {...form.attributes}
  class="flex max-w-md flex-col gap-3 pt-2"
  aria-label={entry === undefined ? "Add a decider" : `Edit ${entry.id}`}
>
  {#if entry !== undefined}<input {...fields.originalId.as("hidden", entry.id)} />{/if}
  {#if result?.gone !== undefined}
    <p role="alert" class="text-destructive text-xs">{result.gone}</p>
  {/if}
  <FieldIssues issues={rootIssues(all)} />
  <SettingsField label="Id" issues={issuesFor(all, "id")}>
    {#snippet control(aria)}
      <input
        {...fields.id.as("text", entry?.id ?? "")}
        {...aria}
        readonly={entry !== undefined}
        class={inputClass}
      />
    {/snippet}
  </SettingsField>
  <SettingsField label="URL" issues={issuesFor(all, "url")}>
    {#snippet control(aria)}
      <input {...fields.url.as("text", entry?.url ?? "")} {...aria} class={inputClass} />
    {/snippet}
  </SettingsField>
  <SettingsField label="Model" issues={issuesFor(all, "model")}>
    {#snippet control(aria)}
      <input {...fields.model.as("text", entry?.model ?? "")} {...aria} class={inputClass} />
    {/snippet}
  </SettingsField>
  <SettingsField label="Key variable" note={KEY_VARIABLE_HINT} issues={issuesFor(all, "keyEnv")}>
    {#snippet control(aria)}
      <input
        {...fields.keyEnv.as("text", entry?.keyEnv ?? "")}
        {...aria}
        autocomplete="off"
        class={inputClass}
      />
    {/snippet}
  </SettingsField>
  <SettingsField label="Timeout (ms)" issues={issuesFor(all, "timeoutMs")}>
    {#snippet control(aria)}
      <input
        {...fields.timeoutMs.as("number", entry?.timeoutMs)}
        {...aria}
        step="any"
        class={inputClass}
      />
    {/snippet}
  </SettingsField>
  <div class="flex items-center gap-3">
    <Button type="submit" size="sm" disabled={form.form.pending > 0}
      >{entry === undefined ? "Add decider" : "Save"}</Button
    >
    {#if result?.saved !== undefined && (all ?? []).length === 0}
      <p role="status" class="text-sm">Saved {result.saved}.</p>
    {/if}
  </div>
</form>
