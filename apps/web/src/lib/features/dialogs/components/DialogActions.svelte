<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { dialogActions, visibleActions } from "../actions.ts";
  import { getDialogStack } from "../hooks/use-dialog-stack.svelte.ts";

  const dialogs = getDialogStack();
  const projectId = $derived(page.params.project);
  const actions = $derived(visibleActions(dialogActions(), projectId));
</script>

{#if actions.length > 0}
  <div class="flex gap-2 border-b px-4 py-1">
    {#each actions as action (action.id)}
      <Button
        variant="outline"
        size="sm"
        onclick={() => {
          if (projectId !== undefined) action.run({ projectId, stack: dialogs });
        }}
      >
        {action.label}
      </Button>
    {/each}
  </div>
{/if}
