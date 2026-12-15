<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { PROJECT_HELD, deleteProjectPrompt } from "../domain/copy.ts";
  import { rootIssues } from "../domain/issues.ts";
  import { useProjectDelete } from "../hooks/use-project-delete.svelte.ts";
  import type { ProjectSettingsView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
  const form = useProjectDelete().form;
  let confirming = $state(false);
  const holders = $derived(view.packs.holders);
</script>

<form {...form} class="flex flex-col gap-2">
  <input {...form.fields.projectId.as("hidden", view.project.id)} />
  {#if confirming}
    <p role="alert" class="text-sm">
      {deleteProjectPrompt(view.project.name, view.project.clonePath)}
    </p>
    <div class="flex gap-2">
      <Button type="submit" size="sm" variant="destructive" disabled={form.pending > 0}>
        Confirm delete
      </Button>
      <Button type="button" size="sm" variant="outline" onclick={() => (confirming = false)}>
        Cancel
      </Button>
    </div>
  {:else}
    <div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={holders.length > 0}
        onclick={() => (confirming = true)}
      >
        Delete project
      </Button>
    </div>
  {/if}
  {#if holders.length > 0}
    <p class="text-sm">{PROJECT_HELD}</p>
    <ul class="text-sm">
      {#each holders as holder (holder.id)}
        <li>{holder.kind}: {holder.title ?? holder.id}</li>
      {/each}
    </ul>
  {/if}
  <FieldIssues issues={rootIssues(form.fields.allIssues())} />
</form>
