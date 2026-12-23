<script lang="ts" module>
  import { registerAppDialogKinds } from "./dialog-kinds.ts";

  // Registers once per module instance (server request or browser), not once per render.
  const kindsRegistered = registerAppDialogKinds();
</script>

<script lang="ts">
  import "../app.css";
  import DialogHost from "#lib/features/dialogs/components/DialogHost.svelte";
  import {
    setDialogStack,
    useDialogStack,
  } from "#lib/features/dialogs/hooks/use-dialog-stack.svelte.ts";
  import { useHydrationMarker } from "#lib/shared/hooks/use-hydration-marker.svelte.ts";
  import { setShortcuts, useShortcuts } from "#lib/shared/hooks/use-shortcuts.svelte.ts";

  let { children } = $props();

  // Contexts are set before the first await: Svelte does not restore context after one.
  setShortcuts(useShortcuts());
  setDialogStack(useDialogStack());
  useHydrationMarker();
  await kindsRegistered;
</script>

{@render children()}
<DialogHost />
