<script lang="ts">
  import { dialogKind, getDialogStack } from "#lib/features/dialogs/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";

  interface Props {
    sessionId: string;
    /** Id of the element that names the step of the session. */
    describedBy: string;
  }

  let { sessionId, describedBy }: Props = $props();
  const dialogs = getDialogStack();
</script>

{#if dialogKind("session") !== undefined}
  <Button
    variant="outline"
    size="xs"
    aria-describedby={describedBy}
    onclick={() => dialogs.open({ kind: "session", id: sessionId })}
  >
    Open session
  </Button>
{/if}
