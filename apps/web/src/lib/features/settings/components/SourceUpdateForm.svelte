<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { updateLines } from "../domain/format.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { SourceUpdateForm } from "../hooks/use-skill-library.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    form: SourceUpdateForm;
    id: number;
  }

  let { form, id }: Props = $props();
  const result = $derived(form.result);
</script>

<form {...form} class="flex flex-col gap-1">
  <input {...form.fields.id.as("hidden", id)} />
  <Button type="submit" size="xs" variant="outline" disabled={form.pending > 0}>Update</Button>
  <FieldIssues issues={rootIssues(form.fields.allIssues())} />
  {#if result !== undefined}
    {#each updateLines(result) as line (line)}
      <p role="status" class="text-xs">{line}</p>
    {/each}
  {/if}
</form>
