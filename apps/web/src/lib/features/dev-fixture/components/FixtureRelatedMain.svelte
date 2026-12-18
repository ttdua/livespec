<script lang="ts">
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";

  let { item }: MainPanelProps = $props();
</script>

<h2 class="text-lg font-medium">{item.title}</h2>
