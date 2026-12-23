<script lang="ts">
  import { getDialogStack } from "#lib/features/dialogs/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";

  let { projectId }: { projectId: string } = $props();
  const dialogs = getDialogStack();
</script>

<Button
  variant="outline"
  size="sm"
  onclick={() => dialogs.openOrReturn({ kind: "chat", id: projectId })}
>
  Chat
</Button>
