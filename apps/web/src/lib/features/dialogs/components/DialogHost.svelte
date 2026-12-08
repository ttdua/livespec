<script lang="ts">
  import { formatDialogRef } from "../domain.ts";
  import { getDialogStack } from "../hooks/use-dialog-stack.svelte.ts";
  import DialogLayer from "./DialogLayer.svelte";

  const dialogs = getDialogStack();
</script>

{#each dialogs.stack as ref, i (formatDialogRef(ref) + "@" + i)}
  <DialogLayer {ref} {i} depth={dialogs.stack.length - 1 - i} />
{/each}
