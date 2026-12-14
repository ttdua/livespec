<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import type { useSkillLibrary } from "../hooks/use-skill-library.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    form: ReturnType<typeof useSkillLibrary>["importForm"];
  }

  let { form }: Props = $props();
  const fields = $derived(form.fields);
  const kind = $derived(fields.kind.value() === "folder" ? "folder" : "git");
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

<form {...form} class="flex max-w-md flex-col gap-3" aria-label="Import a source">
  <h3 class="font-medium">Import a source</h3>
  <FieldIssues issues={rootIssues(fields.allIssues())} />
  <fieldset class="flex gap-4 text-sm">
    <legend class="sr-only">Source kind</legend>
    <label class="flex items-center gap-1">
      <input {...fields.kind.as("radio", "git", true)} />
      Git repository
    </label>
    <label class="flex items-center gap-1">
      <input {...fields.kind.as("radio", "folder")} />
      Folder
    </label>
  </fieldset>
  {#if kind === "git"}
    <SettingsField label="Repository URL" issues={issuesFor(fields.allIssues(), "url")}>
      {#snippet control(aria)}
        <input {...fields.url.as("text")} {...aria} class={inputClass} />
      {/snippet}
    </SettingsField>
    <SettingsField label="Ref" issues={issuesFor(fields.allIssues(), "ref")}>
      {#snippet control(aria)}
        <input {...fields.ref.as("text")} {...aria} class={inputClass} />
      {/snippet}
    </SettingsField>
  {:else}
    <SettingsField label="Folder path" issues={issuesFor(fields.allIssues(), "path")}>
      {#snippet control(aria)}
        <input {...fields.path.as("text")} {...aria} class={inputClass} />
      {/snippet}
    </SettingsField>
  {/if}
  <div class="flex items-center gap-3">
    <Button type="submit" size="sm" disabled={form.pending > 0}>Import</Button>
    {#if form.result !== undefined}
      <p role="status" class="text-sm">Imported: {form.result.imported.join(", ")}</p>
    {/if}
  </div>
</form>
