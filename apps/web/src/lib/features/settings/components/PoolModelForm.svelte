<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import type { PoolModelAddHandle } from "../hooks/use-providers.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    form: PoolModelAddHandle;
  }

  let { form }: Props = $props();
  const fields = $derived(form.fields);
  const all = $derived(fields.allIssues());
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

<form {...form} class="flex max-w-md flex-col gap-3" aria-label="Add a pool model">
  <FieldIssues issues={rootIssues(all)} />
  <SettingsField label="Model" note="provider/id" issues={issuesFor(all, "modelId")}>
    {#snippet control(aria)}
      <input {...fields.modelId.as("text")} {...aria} class={inputClass} />
    {/snippet}
  </SettingsField>
  <SettingsField label="Notes" issues={issuesFor(all, "notes")}>
    {#snippet control(aria)}
      <input {...fields.notes.as("text")} {...aria} class={inputClass} />
    {/snippet}
  </SettingsField>
  <div>
    <Button type="submit" size="sm" disabled={form.pending > 0}>Add to pool</Button>
  </div>
</form>
