<script lang="ts">
  import type { DialogRef } from "../domain.ts";
  import { useDialogTitle } from "../hooks/use-dialog-title.svelte.ts";

  let { crumb }: { crumb: DialogRef } = $props();

  const title = useDialogTitle(() => crumb);
</script>

{title.text}
