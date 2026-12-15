<script lang="ts">
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";

  let { count }: { count: number } = $props();
</script>

{#if count > 0}
  <Badge>{count} waiting for you</Badge>
{/if}
