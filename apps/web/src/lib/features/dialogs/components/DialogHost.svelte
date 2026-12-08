<script lang="ts">
  import { formatDialogRef } from "../domain.ts";
  import { getDialogStack } from "../hooks/use-dialog-stack.svelte.ts";
  import { useStackVersions } from "../hooks/use-stack-versions.svelte.ts";
  import DialogLayer from "./DialogLayer.svelte";

  const dialogs = getDialogStack();
  const versions = useStackVersions(() => dialogs.stack);
</script>

{#each dialogs.stack as ref, i (formatDialogRef(ref) + "@" + i)}
  <DialogLayer {ref} {i} depth={dialogs.stack.length - 1 - i} latest={versions.of(ref)} />
{/each}
