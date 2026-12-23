<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { removeServerPrompt } from "../domain/copy.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { ServerRemoveForm } from "../hooks/use-mcp-library.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    form: ServerRemoveForm;
    name: string;
  }

  let { form, name }: Props = $props();
  let confirming = $state(false);
</script>

<form {...form} class="flex flex-col gap-1">
  <input {...form.fields.name.as("hidden", name)} />
  {#if confirming}
    <p role="alert" class="text-sm">{removeServerPrompt(name)}</p>
    <div class="flex gap-2">
      <Button type="submit" size="xs" variant="destructive" disabled={form.pending > 0}
        >Confirm</Button
      >
      <Button type="button" size="xs" variant="outline" onclick={() => (confirming = false)}
        >Cancel</Button
      >
    </div>
  {:else}
    <Button type="button" size="xs" variant="outline" onclick={() => (confirming = true)}>
      Remove<span class="sr-only"> {name}</span>
    </Button>
  {/if}
  <FieldIssues issues={rootIssues(form.fields.allIssues())} />
</form>
