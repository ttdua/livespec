<script lang="ts">
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";

  let { item }: MainPanelProps = $props();
</script>

<div class="p-4 text-sm" data-testid="fixture-related-panel">Related panel of {item.title}</div>
