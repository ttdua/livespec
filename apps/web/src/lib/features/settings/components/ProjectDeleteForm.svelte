<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { PROJECT_HELD, deleteProjectPrompt } from "../domain/copy.ts";
  import { rootIssues } from "../domain/issues.ts";
  import { useDeleteConfirmation } from "../hooks/use-delete-confirmation.svelte.ts";
  import { useProjectDelete } from "../hooks/use-project-delete.svelte.ts";
  import type { ProjectSettingsView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
  const holders = $derived(view.packs.holders);
  const confirmation = useDeleteConfirmation(() => holders.length > 0);
  // A refusal closes the prompt; `cancel` hands focus to the trigger, or to the reason while held.
  const { form, enhanced } = useProjectDelete(
    () => view.project.id,
    () => confirmation.cancel(),
  );
  const heldId = $props.id();
</script>

<form {...enhanced} class="flex flex-col gap-2">
  <input {...form.fields.projectId.as("hidden", view.project.id)} />
  {#if confirmation.confirming}
    <p role="alert" class="text-sm">
      {deleteProjectPrompt(view.project.name, view.project.clonePath)}
    </p>
    <div class="flex gap-2">
      <Button
        type="submit"
        size="sm"
        variant="destructive"
        disabled={form.pending > 0}
        {@attach confirmation.focusOnMount}
      >
        Confirm delete
      </Button>
      <Button type="button" size="sm" variant="outline" onclick={() => confirmation.cancel()}>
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
        aria-describedby={holders.length > 0 ? heldId : undefined}
        onclick={() => confirmation.open()}
        {@attach confirmation.focusIfRestored}
      >
        Delete project
      </Button>
    </div>
  {/if}
  {#if holders.length > 0}
    <p id={heldId} tabindex="-1" class="text-sm" {@attach confirmation.focusReasonIfRestored}>
      {PROJECT_HELD}
    </p>
    <ul class="text-sm">
      {#each holders as holder (holder.id)}
        <li>{holder.kind}: {holder.title ?? holder.id}</li>
      {/each}
    </ul>
  {/if}
  <FieldIssues issues={rootIssues(form.fields.allIssues())} />
</form>
